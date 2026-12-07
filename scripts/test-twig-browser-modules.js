#!/usr/bin/env node
/**
 * @file Prove packed Twig Storybooks handle a hoisted CommonJS path package.
 */

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { launch } from 'puppeteer';
import { preview } from 'vite';
import { run } from './lib/proc.js';
import { recordBrowserEvidence } from './lib/release-evidence.js';

const projectDir = resolve(process.argv[2] || '.');
const warningText = 'Missing fs and path modules.';
const pluginName = 'emulsify-twig-browser-modules';
const storyId = 'fixtures-mixed-storybook--twig-card';
const timeout = 60_000;
const commandOptions = {
  cwd: projectDir,
  env: { ...process.env, CI: '1', FORCE_COLOR: '0' },
  echoOutputOnFailure: true,
  stdio: ['ignore', 'pipe', 'pipe'],
  timeout: 120_000,
};

function assertPathDependency(expectedVersion) {
  const result = spawnSync('npm', ['ls', 'path', '--all', '--json'], {
    ...commandOptions,
    encoding: 'utf8',
  });
  const graph = JSON.parse(result.stdout);
  const manifestPath = join(projectDir, 'node_modules/path/package.json');
  if (expectedVersion) {
    assert.equal(result.status, 0, result.stderr);
    assert.equal(graph.dependencies?.path?.version, expectedVersion);
    assert.equal(
      JSON.parse(readFileSync(manifestPath, 'utf8')).version,
      expectedVersion,
    );
  } else {
    assert.ok([0, 1].includes(result.status), result.stderr);
    assert.ok(!graph.error, result.stderr);
    assert.ok(!existsSync(manifestPath), 'path must not remain hoisted.');
    assert.deepEqual(
      graph.dependencies || {},
      {},
      'npm must resolve no path package.',
    );
  }
}

async function checkPage(browser, baseUrl, label, expectWarning) {
  const page = await browser.newPage();
  page.setDefaultTimeout(timeout);
  const messages = [];
  const errors = [];
  page.on('console', (message) => messages.push(message.text()));
  page.on('pageerror', (error) => errors.push(error.message));

  try {
    await page.goto(`${baseUrl}/iframe.html?id=${storyId}&viewMode=story`);
    const heading = await page.waitForSelector('#storybook-root article > h2', {
      visible: true,
    });
    assert.equal(
      await heading.evaluate((element) => element.textContent),
      'Twig fixture',
    );
    const renderMarker = await page.waitForSelector('[data-rendered-by]');
    assert.equal(
      await renderMarker.evaluate((element) => element.textContent),
      'default-render',
    );
    assert.deepEqual(errors, [], `${label} must not throw browser errors.`);
    assert.equal(
      messages.some((message) => message.includes(warningText)),
      expectWarning,
      `${label}: ${expectWarning ? 'expected' : 'unexpected'} fs/path warning.`,
    );
    if (expectWarning) {
      assert.ok(
        messages.some(
          (message) =>
            message.includes(warningText) &&
            message.includes('process is not defined'),
        ),
        `${label}: negative control must reproduce the hoisted path failure.`,
      );
    }
    console.log(
      `✓ ${label}: Twig rendered; fs/path warning ${expectWarning ? 'observed' : 'absent'}.`,
    );
  } catch (error) {
    throw new Error(
      `${label}: ${error.message}\nBrowser messages: ${JSON.stringify(messages)}\nPage errors: ${JSON.stringify(errors)}`,
      { cause: error },
    );
  } finally {
    await page.close();
  }
}

async function availablePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function stopDev(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null)
    return;
  const stopped = new Promise((resolve) => child.once('close', resolve));
  const kill = (signal) => {
    try {
      if (process.platform === 'win32') child.kill(signal);
      else process.kill(-child.pid, signal);
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  };
  kill('SIGTERM');
  const force = setTimeout(() => kill('SIGKILL'), 5_000);
  try {
    await stopped;
  } finally {
    clearTimeout(force);
  }
}

async function checkDev(browser, label, expectWarning) {
  // Every control must optimize Twig again rather than reusing the prior run.
  for (const cache of ['node_modules/.cache', 'node_modules/.vite', '.cache']) {
    rmSync(join(projectDir, cache), { force: true, recursive: true });
  }
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(
    join(projectDir, 'node_modules/.bin/storybook'),
    [
      'dev',
      '-c',
      'node_modules/@emulsify/core/.storybook',
      '--ci',
      '--no-open',
      '--exact-port',
      '--host',
      '127.0.0.1',
      '-p',
      String(port),
    ],
    {
      cwd: projectDir,
      env: commandOptions.env,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let output = '';
  let spawnError;
  child.on('error', (error) => {
    spawnError = error;
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (data) => {
      output = `${output}${data}`.slice(-100_000);
    });
  }

  try {
    const deadline = Date.now() + timeout;
    while (true) {
      if (spawnError) throw spawnError;
      assert.equal(child.exitCode, null, `Storybook exited early: ${output}`);
      assert.ok(
        Date.now() < deadline,
        `Storybook startup timed out: ${output}`,
      );
      try {
        const response = await fetch(`${baseUrl}/index.json`, {
          signal: AbortSignal.timeout(1_000),
        });
        if (response.ok) break;
      } catch {
        // The listener is not ready yet.
      }
      await delay(200);
    }
    await checkPage(browser, baseUrl, `${label}/dev`, expectWarning);
  } catch (error) {
    throw new Error(`${error.message}\nStorybook output:\n${output}`, {
      cause: error,
    });
  } finally {
    await stopDev(child);
  }
}

async function checkBoth(browser, label, expectWarning, rebuild = false) {
  if (rebuild) run('npm', ['run', 'storybook-build'], commandOptions);
  const server = await preview({
    configFile: false,
    root: projectDir,
    build: { outDir: '.out' },
    preview: { host: '127.0.0.1', port: 0, strictPort: true },
    logLevel: 'silent',
  });
  try {
    const { port } = server.httpServer.address();
    await checkPage(
      browser,
      `http://127.0.0.1:${port}`,
      `${label}/build`,
      expectWarning,
    );
  } finally {
    await server.close();
  }
  await checkDev(browser, label, expectWarning);
}

function disableFix() {
  const configDir = join(projectDir, 'config/emulsify-core/storybook');
  mkdirSync(configDir, { recursive: true });
  // Exercise the documented consumer extension hook; installed Core stays intact.
  writeFileSync(
    join(configDir, 'main.js'),
    `function withoutShim(plugins) {
  const flattened = plugins.flat(Infinity);
  if (!flattened.some((plugin) => plugin?.name === '${pluginName}')) {
    throw new Error('Negative control did not find ${pluginName}.');
  }
  return flattened.filter((plugin) => plugin?.name !== '${pluginName}');
}

export function extendConfig(config) {
  const viteFinal = config.viteFinal;
  return {
    ...config,
    async viteFinal(viteConfig, context) {
      const merged = await viteFinal(viteConfig, context);
      return {
        ...merged,
        plugins: withoutShim(merged.plugins),
        optimizeDeps: {
          ...merged.optimizeDeps,
          rolldownOptions: {
            ...merged.optimizeDeps.rolldownOptions,
            plugins: withoutShim(merged.optimizeDeps.rolldownOptions.plugins),
          },
        },
      };
    },
  };
}
`,
  );
}

async function main() {
  assert.ok(
    process.argv[2],
    'Usage: node scripts/test-twig-browser-modules.js <consumer-directory>',
  );
  assertPathDependency('0.12.7');
  const browser = await launch({
    // Keep the Playwright override as a fallback for one release.
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH
      ? undefined
      : process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: process.env.CI ? ['--disable-setuid-sandbox', '--no-sandbox'] : [],
    headless: true,
  });
  try {
    const version = await browser.version();
    console.log(`Twig consumer browser: ${version}`);
    if (process.env.EMULSIFY_RELEASE_EVIDENCE_EVENTS) {
      recordBrowserEvidence('twig-browser-modules', version);
    }
    await checkBoth(browser, 'hoisted-path/fixed', false);
    disableFix();
    await checkBoth(browser, 'hoisted-path/without-fix', true, true);
    run(
      'npm',
      ['uninstall', 'path', '--no-audit', '--no-fund'],
      commandOptions,
    );
    assertPathDependency();
    await checkBoth(browser, 'native-browser-stub/without-fix', false, true);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
