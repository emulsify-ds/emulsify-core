/**
 * @file Integration tests for the shipped Vite configuration.
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

describe('Vite build policy', () => {
  let projectDir;

  afterEach(() => {
    if (projectDir) rmSync(projectDir, { recursive: true, force: true });
  });

  it('keeps watch output readable and development-only source maps enabled', () => {
    const configUrl = pathToFileURL(
      join(process.cwd(), 'config/vite/vite.config.js'),
    ).href;
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `
          const { default: viteConfig } = await import(${JSON.stringify(configUrl)});

          process.argv = ['node', 'vite', 'build', '--watch'];
          const watchConfig = await viteConfig({ command: 'build' });

          process.argv = ['node', 'vite', 'build'];
          const productionConfig = await viteConfig({ command: 'build' });

          console.log(JSON.stringify({
            watch: {
              sourcemap: watchConfig.build.sourcemap,
              minify: watchConfig.build.minify,
              cssMinify: watchConfig.build.cssMinify,
            },
            production: {
              sourcemap: productionConfig.build.sourcemap,
              minify: productionConfig.build.minify,
              cssMinify: productionConfig.build.cssMinify,
            },
          }));
        `,
      ],
      { cwd: process.cwd(), encoding: 'utf8' },
    );

    if (result.status !== 0) {
      throw new Error(result.stderr || result.stdout);
    }

    expect(JSON.parse(result.stdout)).toEqual({
      watch: {
        sourcemap: true,
        minify: false,
        cssMinify: false,
      },
      production: {
        sourcemap: false,
        minify: true,
        cssMinify: true,
      },
    });
  });

  it.each([
    ['serve', ['serve']],
    ['watch build', ['build', '--watch']],
  ])('enables dev CSS source maps for %s without a warning', (_label, args) => {
    const configUrl = pathToFileURL(
      join(process.cwd(), 'config/vite/vite.config.js'),
    ).href;
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `
          import { createLogger, resolveConfig } from 'vite';

          const { default: viteConfig } = await import(${JSON.stringify(configUrl)});
          const args = ${JSON.stringify(args)};
          const [command] = args;
          process.argv = ['node', 'vite', ...args];

          const warnings = [];
          const customLogger = createLogger('silent');
          customLogger.warn = (message) => warnings.push(message);
          customLogger.warnOnce = customLogger.warn;

          const config = await viteConfig({ command });
          const resolved = await resolveConfig({
            ...config,
            configFile: false,
            customLogger,
          }, command);

          console.log(JSON.stringify({
            sourcemap: config.dev?.sourcemap,
            deprecatedOption: Object.hasOwn(config.css ?? {}, 'devSourcemap'),
            resolvedSourcemap: resolved.dev.sourcemap,
            warnings,
          }));
        `,
      ],
      { cwd: process.cwd(), encoding: 'utf8' },
    );

    if (result.status !== 0) {
      throw new Error(result.stderr || result.stdout);
    }

    // The watch reporter can print its banner before the final JSON line.
    expect(JSON.parse(result.stdout.trim().split('\n').at(-1))).toEqual({
      sourcemap: { css: true },
      deprecatedOption: false,
      resolvedSourcemap: { js: true, css: true },
      warnings: [],
    });
  });

  it.each([
    ['a synchronous', '', { watch: {} }],
    ['an asynchronous', 'async ', { watch: {}, cssMinify: true }],
  ])(
    'applies development defaults when %s project extension enables watch',
    (_label, modifier, build) => {
      projectDir = mkdtempSync(join(tmpdir(), 'emulsify-watch-config-'));
      const extensionDir = join(projectDir, 'config/emulsify-core/vite');
      mkdirSync(extensionDir, { recursive: true });
      writeFileSync(
        join(projectDir, 'project.emulsify.json'),
        '{"project":{"platform":"none"}}\n',
      );
      writeFileSync(
        join(extensionDir, 'plugins.mjs'),
        `export ${modifier}function extendConfig(config, { env }) {
        return {
          build: ${JSON.stringify(build)},
          define: { __EXTENSION_CONTEXT__: JSON.stringify(config.root === env.projectDir) },
        };
      }
      `,
      );

      const configUrl = pathToFileURL(
        join(process.cwd(), 'config/vite/vite.config.js'),
      ).href;
      const result = spawnSync(
        process.execPath,
        [
          '--input-type=module',
          '--eval',
          `
          const { default: viteConfig } = await import(${JSON.stringify(configUrl)});
          process.argv = ['node', 'vite', 'build'];
          const config = await viteConfig({ command: 'build' });
          console.log(JSON.stringify({
            watch: config.build.watch,
            sourcemap: config.build.sourcemap,
            minify: config.build.minify,
            cssMinify: config.build.cssMinify,
            extensionContext: config.define?.__EXTENSION_CONTEXT__,
          }));
        `,
        ],
        { cwd: projectDir, encoding: 'utf8' },
      );

      if (result.status !== 0) {
        throw new Error(result.stderr || result.stdout);
      }

      expect(JSON.parse(result.stdout)).toEqual({
        watch: {},
        sourcemap: true,
        minify: false,
        cssMinify: build.cssMinify ?? false,
        extensionContext: 'true',
      });
    },
  );
});
