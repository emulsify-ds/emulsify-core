/**
 * @file Integration tests for the shipped Vite configuration.
 */

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

describe('Vite build policy', () => {
  let projectDir;

  afterEach(() => {
    if (projectDir) rmSync(projectDir, { recursive: true, force: true });
  });

  it('routes assets imported by JavaScript through source and asset roots', () => {
    projectDir = mkdtempSync(join(tmpdir(), 'emulsify-asset-output-'));
    const write = (file, contents) => {
      const target = join(projectDir, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, contents);
    };
    write(
      'project.emulsify.json',
      JSON.stringify({
        variant: {
          structureImplementations: [
            { name: 'base', directory: 'src/system' },
            { name: 'previews', directory: 'src/demos', storybook: true },
          ],
        },
        assets: { roots: ['design/media'] },
      }),
    );
    write('src/system/icons/visible.svg', '<svg><path/></svg>');
    write('src/system/icons/sb-hidden.svg', '<svg><path/></svg>');
    write('src/demos/icons/example.svg', '<svg><path/></svg>');
    write('src/system/images/mark.svg', '<svg id="mark"/>');
    write('src/assets/images/photo.svg', '<svg id="photo"/>');
    write('design/media/images/logo.svg', '<svg id="logo"/>');
    write('src/demos/images/example.svg', '<svg id="example"/>');
    write(
      'src/system/base.js',
      `import mark from './images/mark.svg?no-inline';
      import photo from '../assets/images/photo.svg?no-inline';
      import logo from '../../design/media/images/logo.svg?no-inline';
      window.images = [mark, photo, logo];`,
    );
    write(
      'src/demos/page.js',
      `import example from './images/example.svg?no-inline';
      window.example = example;`,
    );

    const result = spawnSync(
      process.execPath,
      [
        join(process.cwd(), 'node_modules/vite/bin/vite.js'),
        'build',
        '--config',
        join(process.cwd(), 'config/vite/vite.config.js'),
        '--configLoader',
        'native',
      ],
      { cwd: projectDir, encoding: 'utf8' },
    );
    if (result.status !== 0) {
      throw new Error(result.stderr || result.stdout);
    }

    const output = join(projectDir, 'dist');
    expect(existsSync(join(output, 'src'))).toBe(false);
    expect(existsSync(join(output, 'design'))).toBe(false);
    const sprite = readFileSync(join(output, 'assets/icons.svg'), 'utf8');
    expect(sprite).toContain('id="visible"');
    expect(sprite).not.toContain('id="sb-hidden"');
    expect(sprite).not.toContain('id="example"');
    const base = readFileSync(join(output, 'base/base.js'), 'utf8');
    for (const file of [
      'base/images/mark.svg',
      'assets/images/photo.svg',
      'assets/images/logo.svg',
    ]) {
      expect(existsSync(join(output, file))).toBe(true);
      expect(base).toContain(file);
    }
    const preview = 'storybook/previews/images/example.svg';
    expect(existsSync(join(output, preview))).toBe(true);
    expect(
      readFileSync(join(output, 'storybook/previews/page.js'), 'utf8'),
    ).toContain(preview);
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
