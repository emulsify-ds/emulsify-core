/**
 * @file Integration tests for the shipped Vite configuration.
 */

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { toPosixPath } from './utils/paths.js';

function buildPolicy(cwd, ...flags) {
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
        process.argv = ['node', 'vite', 'build', ...${JSON.stringify(flags)}];
        const { build, define } = await viteConfig({ command: 'build' });
        console.log(JSON.stringify({
          watch: build.watch,
          sourcemap: build.sourcemap,
          minify: build.minify,
          cssMinify: build.cssMinify,
          extensionContext: define?.__EXTENSION_CONTEXT__,
        }));
      `,
    ],
    { cwd, encoding: 'utf8' },
  );
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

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
    const root = toPosixPath(process.cwd());
    expect(buildPolicy(process.cwd(), '--watch')).toEqual({
      watch: {
        exclude: [
          '**/node_modules/**',
          '**/.git/**',
          `${root}/node_modules/.vite/**`,
          `${root}/dist/**`,
        ],
      },
      sourcemap: true,
      minify: false,
      cssMinify: false,
    });
    expect(buildPolicy(process.cwd())).toEqual({
      sourcemap: false,
      minify: true,
      cssMinify: true,
    });
  });

  it.each([
    ['src/components', true],
    ['components', false],
    ['components/authored', false],
  ])(
    'excludes only generated components with a %s source root',
    (directory, mirrored) => {
      projectDir = mkdtempSync(
        join(realpathSync(tmpdir()), 'emulsify-watch-root-'),
      );
      mkdirSync(join(projectDir, directory), { recursive: true });
      writeFileSync(
        join(projectDir, 'project.emulsify.json'),
        JSON.stringify({
          project: { platform: 'drupal', singleDirectoryComponents: true },
          variant: {
            structureImplementations: [{ name: 'components', directory }],
          },
        }),
      );
      const { watch } = buildPolicy(projectDir, '-w');
      const root = toPosixPath(projectDir);
      expect(watch.exclude).toEqual([
        '**/node_modules/**',
        '**/.git/**',
        `${root}/.vite/**`,
        `${root}/dist/**`,
        ...(mirrored ? [`${root}/components/**`] : []),
      ]);
    },
  );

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
    [
      'a synchronous',
      '',
      {
        watch: { include: 'src/**', exclude: 'src/drafts/**', buildDelay: 100 },
      },
    ],
    [
      'an asynchronous',
      'async ',
      { watch: { exclude: ['private/**', 'tmp/**'] }, cssMinify: true },
    ],
  ])(
    'applies development defaults when %s project extension enables watch',
    (_label, modifier, build) => {
      projectDir = mkdtempSync(
        join(realpathSync(tmpdir()), 'emulsify-watch-config-'),
      );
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
          cacheDir: 'local/cache',
          build: ${JSON.stringify({ outDir: 'web/generated/', ...build })},
          define: { __EXTENSION_CONTEXT__: JSON.stringify(config.root === env.projectDir) },
        };
      }
      `,
      );

      const root = toPosixPath(projectDir);
      expect(buildPolicy(projectDir)).toEqual({
        watch: {
          ...build.watch,
          exclude: [
            ...[build.watch.exclude].flat(),
            '**/node_modules/**',
            '**/.git/**',
            `${root}/local/cache/**`,
            `${root}/web/generated/**`,
          ],
        },
        sourcemap: true,
        minify: false,
        cssMinify: build.cssMinify ?? false,
        extensionContext: 'true',
      });
    },
  );
});
