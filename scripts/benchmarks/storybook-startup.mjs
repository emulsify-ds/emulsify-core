#!/usr/bin/env node
/** @file Measure Storybook dev startup in a project with installed dependencies. */

import { spawn } from 'node:child_process';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { cpus, release, tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { parseArgs, stripVTControlCharacters } from 'node:util';

const cacheNames = ['storybook', 'vite'];
const measure = ['managerMs', 'previewMs', 'wallMs'];
const host = '127.0.0.1';
const units = {
  h: 3600000,
  min: 60000,
  s: 1000,
  ms: 1,
  μs: 0.001,
  µs: 0.001,
  ns: 0.000001,
};
const duration = '(?:\\d+(?:\\.\\d+)?\\s+(?:ns|µs|μs|ms|s|min|h)\\s*)+';
const timingLine = new RegExp(
  '(' + duration + ') for manager\\s+and\\s+(' + duration + ') for preview\\b',
  'u',
);

// Earlier Core releases kept the service name inline and omitted unit spaces.
const readyDuration = '\\d+(?:\\.\\d+)? ?(?:ms|s)';
const readyTimingLine = new RegExp(
  '^[ \\t]*[✓!] (?:storybook )?ready · manager (' +
    readyDuration +
    ') · preview (' +
    readyDuration +
    ')(?: · port \\d+ in use, using \\d+)?$',
  'mu',
);

function milliseconds(durationText) {
  return [...durationText.matchAll(/(\d+(?:\.\d+)?)\s*(\p{L}+)/gu)].reduce(
    (sum, [, amount, unit]) => sum + Number(amount) * units[unit],
    0,
  );
}

/** Read startup timings from Core's ready headline or Storybook's CLI. */
export function parseStartupTimings(output) {
  const plain = stripVTControlCharacters(output);
  const match = readyTimingLine.exec(plain) ?? timingLine.exec(plain);
  if (!match) return null;
  return {
    managerMs: milliseconds(match[1]),
    previewMs: milliseconds(match[2]),
  };
}

function sampleStatistics(samples, metric) {
  const sorted = samples.map((sample) => sample[metric]).sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return {
    median:
      sorted.length % 2
        ? sorted[middle]
        : (sorted[middle - 1] + sorted[middle]) / 2,
    min: sorted[0],
    max: sorted.at(-1),
  };
}

export function summarizeStartupSamples(samples) {
  return Object.fromEntries(
    measure.map((metric) => [metric, sampleStatistics(samples, metric)]),
  );
}

function assertLocalDirectory(directory) {
  const stat = lstatSync(directory, { throwIfNoEntry: false });
  if (stat && !stat.isDirectory()) {
    throw new Error('Expected a real local directory at ' + directory);
  }
}

/** Reset just the Storybook and Vite caches in an isolated consumer. */
export function resetStartupCaches(projectRoot) {
  const modules = join(realpathSync(projectRoot), 'node_modules');
  const cacheRoot = join(modules, '.cache');
  assertLocalDirectory(modules);
  assertLocalDirectory(cacheRoot);
  for (const name of cacheNames) {
    assertLocalDirectory(join(cacheRoot, name));
  }
  for (const name of cacheNames) {
    rmSync(join(cacheRoot, name), { recursive: true, force: true });
  }
}

function settingsFor(projectPath, configPath) {
  const root = realpathSync(projectPath);
  const require = createRequire(join(root, 'package.json'));
  const storybookManifest = require.resolve('storybook/package.json');
  const storybook = JSON.parse(readFileSync(storybookManifest, 'utf8'));
  let coreManifest;
  try {
    coreManifest = require.resolve('@emulsify/core/package.json');
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND' || !configPath) throw error;
  }
  const configDir = configPath
    ? resolve(root, configPath)
    : join(dirname(coreManifest), '.storybook');
  if (!lstatSync(configDir, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error('Storybook config directory does not exist: ' + configDir);
  }
  const bin =
    typeof storybook.bin === 'string' ? storybook.bin : storybook.bin.storybook;
  return {
    root,
    configDir,
    cacheDir: join(root, 'node_modules', '.cache'),
    binPath: resolve(dirname(storybookManifest), bin),
    versions: {
      node: process.version,
      storybook: storybook.version,
      core: coreManifest
        ? JSON.parse(readFileSync(coreManifest, 'utf8')).version
        : null,
    },
  };
}

function reservePort() {
  return new Promise((resolvePort, rejectPort) => {
    const server = createServer();
    server.once('error', rejectPort);
    server.listen({ host, port: 0 }, () => {
      const { port } = server.address();
      server.close((error) => (error ? rejectPort(error) : resolvePort(port)));
    });
  });
}

function storybookArgs(settings, port) {
  // Both releases omit their timings on the --smoke-test branch.
  return [
    settings.binPath,
    'dev',
    '--ci',
    '--no-version-updates',
    '--host',
    host,
    '--port',
    String(port),
    '--exact-port',
    '--config-dir',
    settings.configDir,
  ];
}

function profileNodeOptions(directory) {
  if (!directory) return '';
  // A normal Node exit flushes the V8 profile. A raw SIGINT does not.
  const exit =
    'process.once("SIGINT", () => setImmediate(() => process.exit(0)));';
  return (
    ' --cpu-prof --cpu-prof-dir=' +
    JSON.stringify(directory) +
    ' --import=data:text/javascript,' +
    encodeURIComponent(exit)
  );
}

function runStart(settings, port, home, timeoutMs, profileDir) {
  return new Promise((resolveStart, rejectStart) => {
    const isolatedGroup = process.platform !== 'win32';
    const profileOptions = profileNodeOptions(profileDir);
    const start = performance.now();
    const child = spawn(process.execPath, storybookArgs(settings, port), {
      cwd: settings.root,
      detached: isolatedGroup,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        CACHE_DIR: settings.cacheDir,
        CI: '1',
        FORCE_COLOR: '0',
        HOME: home,
        USERPROFILE: home,
        XDG_CONFIG_HOME: join(home, 'config'),
        XDG_STATE_HOME: join(home, 'state'),
        STORYBOOK_DISABLE_TELEMETRY: '1',
        NODE_OPTIONS: (process.env.NODE_OPTIONS || '') + profileOptions,
      },
    });
    let captured = '';
    let sample;
    let failure;
    let stopping = false;
    let killTimer;
    const startupTimer = setTimeout(() => {
      stop(
        new Error(
          'Storybook did not report both timings within ' + timeoutMs + ' ms.',
        ),
      );
    }, timeoutMs);
    const onInterrupt = () =>
      stop(new Error('Storybook startup benchmark interrupted.'));

    function signal(name) {
      if (!child.pid) return;
      try {
        if (isolatedGroup) process.kill(-child.pid, name);
        else child.kill(name);
      } catch (error) {
        if (error.code !== 'ESRCH') failure ||= error;
      }
    }

    function stop(error) {
      failure ||= error;
      if (stopping) return;
      stopping = true;
      clearTimeout(startupTimer);
      killTimer = setTimeout(() => signal('SIGKILL'), 2000);
      signal('SIGINT');
    }

    function observe(stream) {
      let pending = '';
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        captured = (captured + chunk).slice(-12000);
        if (stopping) return;
        pending += chunk;
        const lines = pending.split('\n');
        pending = lines.pop().slice(-12000);
        const timings = parseStartupTimings(lines.join('\n'));
        if (!timings) return;
        sample = { ...timings, wallMs: performance.now() - start };
        stop();
      });
    }

    process.on('SIGINT', onInterrupt);
    process.on('SIGTERM', onInterrupt);
    observe(child.stdout);
    observe(child.stderr);
    child.once('error', (error) => {
      failure ||= error;
    });
    child.once('close', (code, terminationSignal) => {
      clearTimeout(startupTimer);
      clearTimeout(killTimer);
      process.removeListener('SIGINT', onInterrupt);
      process.removeListener('SIGTERM', onInterrupt);
      if (failure || !sample) {
        rejectStart(
          new Error(
            (failure?.message ??
              'Storybook exited before reporting both timings (' +
                (terminationSignal ?? code) +
                ').') +
              '\n' +
              stripVTControlCharacters(captured).trim(),
          ),
        );
      } else {
        resolveStart(sample);
      }
    });
  });
}

async function profileStartup(settings, port, home, timeoutMs, profileDir) {
  const directory = resolve(profileDir);
  mkdirSync(directory, { recursive: true });
  const before = new Set(readdirSync(directory));
  resetStartupCaches(settings.root);
  const sample = await runStart(settings, port, home, timeoutMs, directory);
  const files = readdirSync(directory).filter(
    (file) => file.endsWith('.cpuprofile') && !before.has(file),
  );
  if (files.length === 0)
    throw new Error('The profiled start produced no CPU profiles.');
  return { mode: 'cold start', sample, files };
}

async function benchmark({
  projectRoot,
  configDir,
  timeoutMs,
  profileDir,
  profileOnly,
}) {
  const settings = settingsFor(projectRoot, configDir);
  const port = await reservePort();
  const home = mkdtempSync(join(tmpdir(), 'emulsify-storybook-home-'));
  const result = {
    project: basename(settings.root),
    configDir: relative(settings.root, settings.configDir),
    versions: settings.versions,
    machine: {
      platform: process.platform,
      arch: process.arch,
      release: release(),
      cpu: cpus()[0]?.model,
    },
  };
  try {
    if (!profileOnly) {
      const warm = [];
      const cold = [];
      resetStartupCaches(settings.root);
      await runStart(settings, port, home, timeoutMs);
      for (let index = 0; index < 5; index += 1) {
        warm.push(await runStart(settings, port, home, timeoutMs));
      }
      for (let index = 0; index < 3; index += 1) {
        resetStartupCaches(settings.root);
        cold.push(await runStart(settings, port, home, timeoutMs));
      }
      result.warm = { samples: warm, stats: summarizeStartupSamples(warm) };
      result.cold = { samples: cold, stats: summarizeStartupSamples(cold) };
    }
    if (profileDir) {
      result.profile = await profileStartup(
        settings,
        port,
        home,
        timeoutMs,
        profileDir,
      );
    }
    return result;
  } finally {
    rmSync(home, { force: true, recursive: true });
  }
}

function saveResult(output, label, result) {
  const target = resolve(output);
  let report = result;
  if (label) {
    try {
      report = JSON.parse(readFileSync(target, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      report = { schemaVersion: 1, cases: {} };
    }
    if (
      !report?.cases ||
      Array.isArray(report.cases) ||
      typeof report.cases !== 'object'
    ) {
      throw new Error(
        'Expected a benchmark report with keyed cases: ' + target,
      );
    }
    report.cases = { ...report.cases, [label]: result };
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(report, null, 2) + '\n');
}

const usage =
  'Usage: node scripts/benchmarks/storybook-startup.mjs --project-root <dir>\n' +
  '  [--config-dir <dir>] [--label <case> --output <report.json>]\n' +
  '  [--timeout-ms <ms>] [--profile-dir <directory> [--profile-only]]\n';

async function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      'project-root': { type: 'string' },
      'config-dir': { type: 'string' },
      'timeout-ms': { type: 'string', default: '60000' },
      'profile-dir': { type: 'string' },
      'profile-only': { type: 'boolean' },
      label: { type: 'string' },
      output: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    process.stdout.write(usage);
    return;
  }
  if (
    !values['project-root'] ||
    (values.label && !values.output) ||
    (values['profile-only'] && (!values['profile-dir'] || values.label))
  ) {
    throw new Error(usage.trim());
  }
  const timeoutMs = Number(values['timeout-ms']);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
    throw new Error('--timeout-ms must be a positive integer.');
  }
  const result = await benchmark({
    projectRoot: values['project-root'],
    configDir: values['config-dir'],
    profileDir: values['profile-dir'],
    profileOnly: values['profile-only'],
    timeoutMs,
  });
  if (values.output) saveResult(values.output, values.label, result);
  else process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  });
}
