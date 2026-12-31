/**
 * @file Exercise the built and development Storybooks of a packed consumer.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { launch } from 'puppeteer';
import { preview } from 'vite';
import { recordBrowserEvidence } from './release-evidence.js';

const timeout = 60_000;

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

async function checkDev(projectDir, check) {
  // Every control must optimize Twig again rather than reusing the prior run.
  for (const cache of ['node_modules/.cache', 'node_modules/.vite', '.cache']) {
    rmSync(join(projectDir, cache), { force: true, recursive: true });
  }
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  // Use the installed CLI directly so Windows does not need a shell wrapper.
  const storybook = join(projectDir, 'node_modules/storybook');
  const { bin } = JSON.parse(
    readFileSync(join(storybook, 'package.json'), 'utf8'),
  );
  const child = spawn(
    process.execPath,
    [
      join(storybook, typeof bin === 'string' ? bin : bin.storybook),
      'dev',
      '-c',
      'node_modules/@emulsify/core/.storybook',
      '--ci',
      '--exact-port',
      '--host',
      '127.0.0.1',
      '-p',
      String(port),
    ],
    {
      cwd: projectDir,
      env: { ...process.env, CI: '1', FORCE_COLOR: '0' },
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
    await check(baseUrl, 'dev');
  } catch (error) {
    throw new Error(`${error.message}\nStorybook output:\n${output}`, {
      cause: error,
    });
  } finally {
    await stopDev(child);
  }
}

export async function checkConsumerStorybook(projectDir, check) {
  const server = await preview({
    configFile: false,
    root: projectDir,
    build: { outDir: '.out' },
    preview: { host: '127.0.0.1', port: 0, strictPort: true },
    logLevel: 'silent',
  });
  try {
    const { port } = server.httpServer.address();
    await check(`http://127.0.0.1:${port}`, 'build');
  } finally {
    await server.close();
  }
  await checkDev(projectDir, check);
}

export async function withConsumerBrowser(name, check) {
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
    console.log(`${name} browser: ${version}`);
    recordBrowserEvidence(name, version);
    await check(browser);
  } finally {
    await browser.close();
  }
}
