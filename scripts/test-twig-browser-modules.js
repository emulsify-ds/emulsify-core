#!/usr/bin/env node
/**
 * @file Check Twig browser shims and optional guides in a packed Storybook.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  checkConsumerStorybook,
  withConsumerBrowser,
} from './lib/consumer-storybook.js';
import { run } from './lib/proc.js';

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

async function checkBoth(check, rebuild = false) {
  if (rebuild) run('npm', ['run', 'storybook-build'], commandOptions);
  await checkConsumerStorybook(projectDir, check);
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

// Exercise the optional addon only in the disposable consumer, after the
// Twig controls. Read the exact pair from the installed package.
async function checkGuides(browser) {
  const {
    dependencies: { storybook },
  } = JSON.parse(
    readFileSync(
      join(projectDir, 'node_modules/@emulsify/core/package.json'),
      'utf8',
    ),
  );
  run(
    'npm',
    [
      'install',
      '--no-audit',
      '--no-fund',
      '--no-save',
      `storybook@${storybook}`,
      `@storybook/addon-docs@${storybook}`,
    ],
    commandOptions,
  );

  const project = join(projectDir, 'project.emulsify.json');
  writeFileSync(
    project,
    JSON.stringify({
      ...JSON.parse(readFileSync(project, 'utf8')),
      variant: {
        structureImplementations: [
          { name: 'components', directory: './src/components/' },
          { name: 'examples', directory: './src/storybook/', storybook: true },
        ],
      },
    }),
  );
  writeFileSync(
    join(projectDir, 'config/emulsify-core/storybook/main.js'),
    'export default { addons: ["@storybook/addon-docs"] };',
  );

  const root = join(projectDir, 'src/storybook');
  assert.ok(!existsSync(root));
  for (const installed of [false, true]) {
    if (installed) {
      mkdirSync(root);
      writeFileSync(
        join(root, 'guide.stories.js'),
        'export default {title: "Examples/Guide"}; export const Example = {render: () => "Example"};',
      );
      writeFileSync(join(root, 'guide.mdx'), '# Optional guide\n');
    }
    await checkBoth(async (baseUrl, mode) => {
      const index = await (await fetch(`${baseUrl}/index.json`)).json();
      assert.ok(index.entries[storyId]);
      const entries = Object.values(index.entries).filter(({ importPath }) =>
        importPath.startsWith('./src/storybook/'),
      );
      assert.deepEqual(
        entries.map(({ type }) => type).sort(),
        installed ? ['docs', 'story'] : [],
      );
      if (installed) {
        const docs = entries.find(({ type }) => type === 'docs');
        const page = await browser.newPage();
        try {
          await page.goto(`${baseUrl}/iframe.html?id=${docs.id}&viewMode=docs`);
          await page.waitForFunction(() =>
            document
              .querySelector('#storybook-docs h1')
              ?.textContent.includes('Optional guide'),
          );
        } finally {
          await page.close();
        }
      }
      console.log(
        `✓ ${mode}: guide ${installed ? 'rendered once' : 'absent'}, component indexed.`,
      );
    }, true);
  }
}

async function main() {
  assert.ok(
    process.argv[2],
    'Usage: node scripts/test-twig-browser-modules.js <consumer-directory>',
  );
  assertPathDependency('0.12.7');
  await withConsumerBrowser('twig-browser-modules', async (browser) => {
    const checkTwig = (label, expectWarning, rebuild) =>
      checkBoth(
        (url, mode) =>
          checkPage(browser, url, `${label}/${mode}`, expectWarning),
        rebuild,
      );
    await checkTwig('hoisted-path/fixed', false);
    disableFix();
    await checkTwig('hoisted-path/without-fix', true, true);
    run(
      'npm',
      ['uninstall', 'path', '--no-audit', '--no-fund'],
      commandOptions,
    );
    assertPathDependency();
    await checkTwig('native-browser-stub/without-fix', false, true);
    await checkGuides(browser);
  });
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
