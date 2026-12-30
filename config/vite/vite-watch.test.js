/**
 * @file Exercise Vite's native watch loop with installed and linked packages.
 */

import { fork } from 'node:child_process';
import { once } from 'node:events';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

function write(file, content) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function createFixture(root) {
  const entry = join(root, 'src/components/card/card.js');
  const installed = join(root, 'node_modules/installed/index.js');
  const linked = join(root, 'packages/linked/index.js');
  write(join(root, 'package.json'), '{"type":"module"}');
  write(join(root, 'project.emulsify.json'), '{"project":{"platform":"none"}}');
  write(entry, 'import "installed"; import "linked";');
  write(installed, 'console.log("installed-v1");');
  write(linked, 'console.log("linked-v1");');
  for (const file of [installed, linked]) {
    write(
      join(dirname(file), 'package.json'),
      '{"type":"module","main":"index.js"}',
    );
  }
  symlinkSync(dirname(linked), join(root, 'node_modules/linked'), 'junction');

  // Observe native build starts even if Core prints no progress or summary.
  write(
    join(root, 'config/emulsify-core/vite/plugins.mjs'),
    `export default {
      name: 'watch-probe',
      config({ build }) {
        // macOS can coalesce or miss events in temporary directories. Use
        // Rolldown's polling backend there, only when the CLI enabled watch.
        if (process.platform === 'darwin' && build?.watch) {
          build.watch.chokidar = { usePolling: true, interval: 100 };
        }
      },
      buildStart() { process.send('start'); },
      writeBundle() { process.send('written'); },
    };`,
  );

  return { entry, installed, linked };
}

it('ignores installed package timestamps but watches source and linked packages', async () => {
  const root = mkdtempSync(
    join(realpathSync.native(tmpdir()), 'emulsify-vite-watch-'),
  );
  let child;
  try {
    const { entry, installed, linked } = createFixture(root);
    // npm extracts files with whole-second mtimes. Rolldown may otherwise
    // discard metadata-only events before they exercise the watch filter.
    const stamp = Math.floor(Date.now() / 1000) - 10;
    utimesSync(installed, stamp, stamp);
    child = fork(
      join(process.cwd(), 'node_modules/vite/bin/vite.js'),
      [
        'build',
        '--watch',
        '--config',
        join(process.cwd(), 'config/vite/vite.config.js'),
      ],
      {
        cwd: root,
        stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
        timeout: 30_000,
      },
    );

    const events = [];
    child.on('message', (event) => events.push(event));
    const bundle = () =>
      readFileSync(join(root, 'dist/components/card/js/card.js'), 'utf8');

    async function waitForBuild(count) {
      while (events.filter((event) => event === 'written').length < count) {
        if (child.exitCode !== null || child.signalCode !== null) {
          throw new Error(
            `Vite exited before build ${count}. Events: ${events}`,
          );
        }
        await delay(50);
      }
    }

    await waitForBuild(1);
    expect(bundle()).toContain('installed-v1');
    expect(bundle()).toContain('linked-v1');
    await delay(250);
    utimesSync(installed, stamp + 2, stamp + 2);
    await delay(3000);
    expect(events).toEqual(['start', 'written']);

    appendFileSync(entry, 'console.log("edited");');
    await waitForBuild(2);
    await delay(500);
    expect(bundle()).toContain('edited');
    expect(events).toEqual(['start', 'written', 'start', 'written']);

    writeFileSync(linked, 'console.log("linked-v2");');
    await waitForBuild(3);
    expect(bundle()).toContain('linked-v2');
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'close');
      child.kill();
      await closed;
    }
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
}, 40000);
