/**
 * @file Tests for the shared Storybook main config.
 */

import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

describe('Storybook main config', () => {
  const themeAssets = {
    from: expect.stringMatching(/[/\\]\.storybook[/\\]brand$/),
    to: '/emulsify-theme',
  };
  describe('guide discovery in a project', () => {
    function loadStories(override) {
      const script = `
        import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
        import { tmpdir } from 'node:os';
        import { join } from 'node:path';
        import { pathToFileURL } from 'node:url';
        import { normalizeStories } from 'storybook/internal/common';
        const repo = process.cwd();
        const dir = mkdtempSync(join(tmpdir(), 'emulsify-guides-'));
        const scope = join(dir, 'node_modules/@emulsify');
        const configDir = join(scope, 'core/.storybook');
        try {
          mkdirSync(scope, { recursive: true });
          symlinkSync(repo, join(scope, 'core'), 'junction');
          process.chdir(dir);
          const workingDir = process.cwd();
          mkdirSync('config/emulsify-core/storybook', { recursive: true });
          writeFileSync('config/emulsify-core/storybook/main.js', ${JSON.stringify(override)});
          writeFileSync('project.emulsify.json', JSON.stringify({
            variant: { structureImplementations: [
              { name: 'components', directory: './src/components/' },
              { name: 'examples', directory: './src/storybook/', storybook: true },
            ] },
          }));
          mkdirSync('src/components', { recursive: true });
          mkdirSync('src/storybook/guides', { recursive: true });
          const files = [
            'src/components/card.stories.tsx', 'src/storybook/guides/start.stories.js',
            'src/components/card.mdx', 'src/storybook/guides/start.mdx', 'src/storybook/other.mdx',
          ];
          for (const file of files) writeFileSync(file, '');
          const { default: config } = await import(pathToFileURL(join(configDir, 'main.js')));
          const entries = normalizeStories(config.stories, { workingDir, configDir });
          const matches = files.map(file =>
            entries.filter(entry => entry.importPathMatcher.test('./' + file)).length
          );
          console.log(JSON.stringify({ stories: config.stories, matches }));
        } finally {
          process.chdir(repo);
          rmSync(dir, { recursive: true, force: true });
        }
      `;
      return JSON.parse(
        execFileSync(process.execPath, [
          '--preserve-symlinks',
          '--input-type=module',
          '--eval',
          script,
        ]).toString(),
      );
    }

    it.each([
      [
        'default export',
        'export default { addons: ["@storybook/addon-docs"] };',
      ],
      [
        'config factory',
        'export default async () => ({ addons: [{ name: "@storybook/addon-docs", options: {} }] });',
      ],
      [
        'extendConfig',
        'export function extendConfig(config) { config.addons.push("/app/node_modules/@storybook/addon-docs"); }',
      ],
      [
        'Windows path',
        String.raw`export default { addons: [{ name: 'C:\\app\\node_modules\\@storybook\\addon-docs\\dist\\index.js' }] };`,
      ],
    ])('includes MDX once with Docs from %s', (_name, override) => {
      expect(loadStories(override).matches).toEqual([1, 1, 1, 1, 1]);
    });

    it.each([
      'export default {};',
      'export default { addons: ["@storybook/addon-docs-extra"] };',
      'export default { addons: ["@storybook/addon-docs"] }; export function extendConfig(config) { return { ...config, addons: [] }; }',
    ])(
      'keeps story-only discovery without Docs in the final addons (%s)',
      (override) => {
        expect(loadStories(override).matches).toEqual([1, 1, 0, 0, 0]);
      },
    );

    it('preserves a project replacement for stories', () => {
      const stories = [
        '../../../../src/components/**/*.stories.tsx',
        { directory: '../../../../src/storybook', files: '**/*.stories.js' },
      ];
      expect(
        loadStories(
          `export default { addons: ['@storybook/addon-docs'], stories: ${JSON.stringify(stories)} };`,
        ).stories,
      ).toEqual(stories);
    });

    it('respects a factory that replaces stories with a single story-only root', () => {
      const { matches } = loadStories(`
        export default ({ env }) => ({
          addons: ['@storybook/addon-docs'],
          stories: [env.projectDir.replaceAll('\\\\', '/') + '/src/components/**/*.stories.@(js|jsx|ts|tsx)'],
        });
      `);
      expect(matches).toEqual([1, 0, 0, 0, 0]);
    });

    it('keeps an explicit MDX glob and discovers other pages exactly once', () => {
      const glob = '../../../../src/storybook/guides/**/*.mdx';
      const { stories, matches } = loadStories(`
        export default { addons: ['@storybook/addon-docs'] };
        export function extendConfig(config) { config.stories.push('${glob}'); }
      `);
      expect(stories.at(-1)).toBe(glob);
      expect(matches).toEqual([1, 1, 1, 1, 1]);
    });
  });

  it.each([false, true])(
    'reports alternate extensions only when the .js override is absent (%s)',
    (hasJsOverride) => {
      const script = `
        const { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } = await import('node:fs');
        const { tmpdir } = await import('node:os');
        const { join } = await import('node:path');
        const { pathToFileURL } = await import('node:url');
        const repoRoot = process.cwd();
        const projectRoot = mkdtempSync(join(tmpdir(), 'emulsify-storybook-overrides-'));
        const scope = join(projectRoot, 'node_modules/@emulsify');
        const directory = join(projectRoot, 'config/emulsify-core/storybook');
        const warnings = [];
        console.warn = message => warnings.push(message);
        try {
          mkdirSync(scope, { recursive: true });
          mkdirSync(directory, { recursive: true });
          symlinkSync(repoRoot, join(scope, 'core'), 'dir');
          writeFileSync(join(directory, 'main.ts'), 'throw new Error("Do not import main.ts");');
          writeFileSync(join(directory, 'preview.mjs'), 'throw new Error("Do not import preview.mjs");');
          if (${JSON.stringify(hasJsOverride)}) {
            writeFileSync(join(directory, 'main.js'), 'export default {};');
            writeFileSync(join(directory, 'preview.js'), 'export const parameters = {};');
          }

          process.chdir(projectRoot);
          const { default: config } = await import(
            pathToFileURL(join(scope, 'core/.storybook/main.js')).href
          );
          const finalConfig = await config.viteFinal({});
          const { ignoredStorybookPreviewOverrides } = JSON.parse(finalConfig.define.__EMULSIFY_ENV__);
          console.log(JSON.stringify({ warnings, ignoredStorybookPreviewOverrides }));
        } finally {
          process.chdir(repoRoot);
          rmSync(projectRoot, { recursive: true, force: true });
        }
      `;
      const output = execFileSync(process.execPath, [
        '--preserve-symlinks',
        '--input-type=module',
        '--eval',
        script,
      ]);
      const { warnings, ignoredStorybookPreviewOverrides } = JSON.parse(
        output.toString(),
      );

      if (hasJsOverride) {
        expect(warnings).toEqual([]);
        expect(ignoredStorybookPreviewOverrides).toBeUndefined();
      } else {
        expect(warnings).toEqual([
          expect.stringMatching(/main\.ts.*main\.js.*extension-points\.md/),
        ]);
        expect(ignoredStorybookPreviewOverrides).toEqual(['preview.mjs']);
      }
    },
  );

  it('appends project preview head overrides from installed package consumers', () => {
    const script = `
      const { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } = await import('node:fs');
      const { tmpdir } = await import('node:os');
      const path = await import('node:path');
      const { pathToFileURL } = await import('node:url');

      const repoRoot = process.cwd();
      const projectRoot = mkdtempSync(path.join(tmpdir(), 'emulsify-storybook-'));
      const packageRoot = path.join(
        projectRoot,
        'node_modules/@emulsify/core',
      );
      mkdirSync(path.dirname(packageRoot), { recursive: true });
      symlinkSync(repoRoot, packageRoot, 'dir');
      mkdirSync(
        path.join(projectRoot, 'config/emulsify-core/storybook'),
        { recursive: true },
      );
      writeFileSync(
        path.join(
          projectRoot,
          'config/emulsify-core/storybook/preview-head.html',
        ),
        '<meta name="preview-override" content="yes">',
      );
      process.chdir(projectRoot);

      const { default: config } = await import(
        pathToFileURL(path.join(packageRoot, '.storybook/main.js')).href
      );

      console.log(JSON.stringify({
        head: config.previewHead('<meta name="existing-preview">'),
      }));
    `;
    const output = execFileSync(process.execPath, [
      '--preserve-symlinks',
      '--input-type=module',
      '--eval',
      script,
    ]);
    const { head } = JSON.parse(output.toString());

    expect(head).toContain('<meta name="existing-preview">');
    expect(head).toContain('<meta name="preview-override" content="yes">');
  });

  it('appends project manager head overrides from installed package consumers', () => {
    const script = `
      const { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } = await import('node:fs');
      const { tmpdir } = await import('node:os');
      const path = await import('node:path');
      const { pathToFileURL } = await import('node:url');

      const repoRoot = process.cwd();
      const projectRoot = mkdtempSync(path.join(tmpdir(), 'emulsify-storybook-'));
      const packageRoot = path.join(
        projectRoot,
        'node_modules/@emulsify/core',
      );
      mkdirSync(path.dirname(packageRoot), { recursive: true });
      symlinkSync(repoRoot, packageRoot, 'dir');
      mkdirSync(
        path.join(projectRoot, 'config/emulsify-core/storybook'),
        { recursive: true },
      );
      writeFileSync(
        path.join(
          projectRoot,
          'config/emulsify-core/storybook/manager-head.html',
        ),
        '<meta name="manager-override" content="yes">',
      );
      process.chdir(projectRoot);

      const { default: config } = await import(
        pathToFileURL(path.join(packageRoot, '.storybook/main.js')).href
      );

      console.log(JSON.stringify({
        head: config.managerHead('<meta name="existing-manager">'),
      }));
    `;
    const output = execFileSync(process.execPath, [
      '--preserve-symlinks',
      '--input-type=module',
      '--eval',
      script,
    ]);
    const { head } = JSON.parse(output.toString());

    expect(head).toContain('<meta name="existing-manager">');
    expect(head).toContain('<meta name="manager-override" content="yes">');
  });

  it('ignores missing project head override files from installed package consumers', () => {
    const script = `
      const { mkdirSync, mkdtempSync, symlinkSync } = await import('node:fs');
      const { tmpdir } = await import('node:os');
      const path = await import('node:path');
      const { pathToFileURL } = await import('node:url');

      const repoRoot = process.cwd();
      const projectRoot = mkdtempSync(path.join(tmpdir(), 'emulsify-storybook-'));
      const packageRoot = path.join(
        projectRoot,
        'node_modules/@emulsify/core',
      );
      mkdirSync(path.dirname(packageRoot), { recursive: true });
      symlinkSync(repoRoot, packageRoot, 'dir');
      process.chdir(projectRoot);

      const { default: config } = await import(
        pathToFileURL(path.join(packageRoot, '.storybook/main.js')).href
      );

      console.log(JSON.stringify({
        previewHead: config.previewHead('<meta name="existing-preview">'),
        managerHead: config.managerHead('<meta name="existing-manager">'),
      }));
    `;
    const output = execFileSync(process.execPath, [
      '--preserve-symlinks',
      '--input-type=module',
      '--eval',
      script,
    ]);
    const { previewHead, managerHead } = JSON.parse(output.toString());

    expect(previewHead).toContain('<meta name="existing-preview">');
    expect(previewHead).not.toContain('preview-override');
    expect(managerHead).toContain('<meta name="existing-manager">');
    expect(managerHead).not.toContain('manager-override');
    expect(managerHead).toContain('rel="preload"');
    expect(managerHead).toContain('font-display: swap');
    expect(managerHead).toContain('./emulsify-theme/MonaSans-Roman.woff2');
    expect(managerHead).toContain('id="emulsify-manager-theme"');
    expect(previewHead).not.toContain('rel="preload"');
    expect(previewHead).toContain('font-display: swap');
    expect(previewHead).toContain('@scope (body) to (.docs-story');
    expect(previewHead).not.toContain('emulsify-manager-theme');
  });

  it('serves project root assets at the /assets URL prefix', () => {
    const script = `
      const path = await import('node:path');
      const { default: config } = await import('./.storybook/main.js');
      console.log(JSON.stringify({
        staticDirs: config.staticDirs,
        expectedFrom: path.resolve(process.cwd(), 'assets'),
      }));
    `;
    const output = execFileSync(process.execPath, [
      '--input-type=module',
      '--eval',
      script,
    ]);
    const { staticDirs, expectedFrom } = JSON.parse(output.toString());

    expect(staticDirs).toContainEqual({
      from: expectedFrom,
      to: '/assets',
    });
  });

  it('serves configured asset roots at the /assets URL prefix', () => {
    const script = `
      const { mkdirSync, mkdtempSync, writeFileSync } = await import('node:fs');
      const { tmpdir } = await import('node:os');
      const path = await import('node:path');
      const { pathToFileURL } = await import('node:url');

      const repoRoot = process.cwd();
      const projectRoot = mkdtempSync(path.join(tmpdir(), 'emulsify-storybook-'));
      mkdirSync(path.join(projectRoot, 'custom-assets'), { recursive: true });
      mkdirSync(path.join(projectRoot, 'src/assets'), { recursive: true });
      writeFileSync(
        path.join(projectRoot, 'project.emulsify.json'),
        JSON.stringify({
          project: {
            platform: 'none',
          },
          projectStructure: {
            assetRoots: ['custom-assets'],
          },
        }),
      );
      process.chdir(projectRoot);

      const { default: config } = await import(
        pathToFileURL(path.join(repoRoot, '.storybook/main.js')).href
      );

      console.log(JSON.stringify({
        staticDirs: config.staticDirs,
        projectRoot: process.cwd(),
      }));
    `;
    const output = execFileSync(process.execPath, [
      '--input-type=module',
      '--eval',
      script,
    ]);
    const { staticDirs, projectRoot } = JSON.parse(output.toString());

    expect(staticDirs).toEqual([
      themeAssets,
      {
        from: join(projectRoot, 'custom-assets'),
        to: '/assets',
      },
      {
        from: join(projectRoot, 'src/assets'),
        to: '/assets',
      },
    ]);
  });

  it('serves compiled dist assets without mounting all dist files at the output root', () => {
    const script = `
      const { mkdirSync, mkdtempSync } = await import('node:fs');
      const { tmpdir } = await import('node:os');
      const path = await import('node:path');
      const { pathToFileURL } = await import('node:url');

      const repoRoot = process.cwd();
      const projectRoot = mkdtempSync(path.join(tmpdir(), 'emulsify-storybook-'));
      mkdirSync(path.join(projectRoot, 'assets'), { recursive: true });
      mkdirSync(path.join(projectRoot, 'dist/assets'), { recursive: true });
      mkdirSync(path.join(projectRoot, 'dist/storybook'), { recursive: true });
      process.chdir(projectRoot);

      const { default: config } = await import(
        pathToFileURL(path.join(repoRoot, '.storybook/main.js')).href
      );

      console.log(JSON.stringify({
        staticDirs: config.staticDirs,
        projectRoot: process.cwd(),
      }));
    `;
    const output = execFileSync(process.execPath, [
      '--input-type=module',
      '--eval',
      script,
    ]);
    const { staticDirs, projectRoot } = JSON.parse(output.toString());

    expect(staticDirs).toEqual([
      themeAssets,
      {
        from: join(projectRoot, 'assets'),
        to: '/assets',
      },
      {
        from: join(projectRoot, 'dist/assets'),
        to: '/assets',
      },
      {
        from: join(projectRoot, 'dist/assets'),
        to: '/',
      },
    ]);
  });

  it.each(['DEVELOPMENT', 'PRODUCTION'])(
    'warns once about an unreadable config in %s',
    (configType) => {
      const script = `
        const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
        const { tmpdir } = await import('node:os');
        const { join } = await import('node:path');
        const { pathToFileURL } = await import('node:url');
        const repoRoot = process.cwd();
        const projectRoot = mkdtempSync(join(tmpdir(), 'emulsify-storybook-config-'));
        const warnings = [];
        console.warn = (message) => warnings.push(message);
        writeFileSync(
          join(projectRoot, 'project.emulsify.json'),
          '{ "project": { "platform": "drupal", "singleDirectoryComponents": true, } }',
        );
        delete process.env.EMULSIFY_PLATFORM;
        process.chdir(projectRoot);
        try {
          const { default: config } = await import(
            pathToFileURL(join(repoRoot, '.storybook/main.js')).href
          );
          const options = { configType: ${JSON.stringify(configType)} };
          const finalConfig = await config.viteFinal({}, options);
          await config.viteFinal({}, options);

          if (options.configType === 'PRODUCTION') {
            const reporter = finalConfig.plugins
              .flat(Infinity)
              .find((plugin) => plugin?.name === 'emulsify-develop-reporter');
            reporter.configResolved(finalConfig);
          }
        } finally {
          process.chdir(repoRoot);
          rmSync(projectRoot, { recursive: true, force: true });
        }
        console.log(JSON.stringify(warnings));
      `;
      const output = execFileSync(process.execPath, [
        '--input-type=module',
        '--eval',
        script,
      ]);
      const warnings = JSON.parse(output.toString());

      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain('Ignored project.emulsify.json');
      expect(warnings[0]).toContain('"Expected double-quoted property name');
      expect(warnings[0]).toContain('platform none');
      expect(warnings[0]).toContain('SDC off');
      expect(warnings[0]).toContain('output strategy dist');
    },
  );

  it.each(['DEVELOPMENT', 'PRODUCTION'])(
    'keeps the shared CSS sourcemap setting in %s',
    (configType) => {
      const script = `
        const { default: config } = await import('./.storybook/main.js');
        const { dev, css } = await config.viteFinal(
          { mode: ${JSON.stringify(configType.toLowerCase())} },
          { configType: ${JSON.stringify(configType)} },
        );
        console.log(JSON.stringify({
          cssSourcemap: dev?.sourcemap?.css,
          hasDeprecatedSourcemap: Object.hasOwn(css, 'devSourcemap'),
        }));
      `;
      const output = execFileSync(process.execPath, [
        '--input-type=module',
        '--eval',
        script,
      ]);

      expect(JSON.parse(output.toString())).toEqual({
        cssSourcemap: true,
        hasDeprecatedSourcemap: false,
      });
    },
  );

  it('keeps Storybook preview build assets separate from static /assets', async () => {
    const script = `
      const { default: config } = await import('./.storybook/main.js');
      const finalConfig = await config.viteFinal({
        mode: 'production',
        build: {
          outDir: '.out',
          assetsDir: 'assets',
          emptyOutDir: false,
        },
        server: {
          fs: {
            allow: [],
          },
        },
        optimizeDeps: {},
      });
      console.log(JSON.stringify(finalConfig.build));
    `;
    const output = execFileSync(process.execPath, [
      '--input-type=module',
      '--eval',
      script,
    ]);
    const build = JSON.parse(output.toString());

    expect(build.outDir).toBe('.out');
    expect(build.assetsDir).toBe('storybook-assets');
    expect(build.emptyOutDir).toBe(false);
  });

  it('fails strict asset mode for a Storybook static build', async () => {
    const script = `
      const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
      const { tmpdir } = await import('node:os');
      const path = await import('node:path');
      const { pathToFileURL } = await import('node:url');

      const repoRoot = process.cwd();
      const projectRoot = mkdtempSync(path.join(tmpdir(), 'emulsify-strict-storybook-'));
      const componentDir = path.join(projectRoot, 'src/components/card');
      mkdirSync(componentDir, { recursive: true });
      writeFileSync(
        path.join(componentDir, 'card.scss'),
        ".card { background: url('./missing.svg#icon'); }",
      );
      process.chdir(projectRoot);

      const { default: config } = await import(
        pathToFileURL(path.join(repoRoot, '.storybook/main.js')).href
      );
      const finalConfig = await config.viteFinal(
        {
          mode: 'production',
          build: { outDir: '.out' },
          server: { fs: { allow: [] } },
          optimizeDeps: {},
        },
        { configType: 'PRODUCTION' },
      );
      const reporter = finalConfig.plugins
        .flat(Infinity)
        .find((plugin) => plugin?.name === 'emulsify-develop-reporter');

      const originalErrorWrite = process.stderr.write;
      process.stderr.write = () => true;
      try {
        finalConfig.customLogger.warnOnce(
          "./missing.svg#icon referenced in ./missing.svg didn't resolve at build time, " +
            'it will remain unchanged to be resolved at runtime',
        );
      } finally {
        process.stderr.write = originalErrorWrite;
      }
      reporter.configResolved(finalConfig);

      const originalWrite = process.stdout.write;
      process.stdout.write = () => true;
      let failure;
      try {
        reporter.closeBundle();
      } catch (error) {
        failure = error.message;
      } finally {
        process.stdout.write = originalWrite;
      }

      process.chdir(repoRoot);
      rmSync(projectRoot, { recursive: true, force: true });
      console.log(JSON.stringify({ failure }));
    `;
    const output = execFileSync(
      process.execPath,
      ['--input-type=module', '--eval', script],
      {
        env: {
          ...process.env,
          EMULSIFY_STRICT_ASSETS: '1',
          // Raw output must not disable the strict-mode collector.
          EMULSIFY_VERBOSE: '1',
        },
      },
    );
    const { failure } = JSON.parse(output.toString());

    expect(failure).toContain('1 CSS asset URL did not resolve');
    expect(failure).toContain('./missing.svg#icon');
    expect(failure).toContain('card/card.scss:1');
  });

  it('reports Sass deprecations for a Storybook static build', async () => {
    const script = `
      const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
      const { tmpdir } = await import('node:os');
      const path = await import('node:path');
      const { pathToFileURL } = await import('node:url');

      const repoRoot = process.cwd();
      const projectRoot = mkdtempSync(path.join(tmpdir(), 'emulsify-sass-storybook-'));
      const stylesheet = path.join(
        projectRoot,
        'src/components/card/card.scss',
      );
      mkdirSync(path.dirname(stylesheet), { recursive: true });
      writeFileSync(stylesheet, '.card { width: 12px / 2; }');
      process.chdir(projectRoot);

      const { default: config } = await import(
        pathToFileURL(path.join(repoRoot, '.storybook/main.js')).href
      );
      const finalConfig = await config.viteFinal(
        {
          mode: 'production',
          build: { outDir: '.out' },
          server: { fs: { allow: [] } },
          optimizeDeps: {},
        },
        { configType: 'PRODUCTION' },
      );
      const reporter = finalConfig.plugins
        .flat(Infinity)
        .find((plugin) => plugin?.name === 'emulsify-develop-reporter');
      const sassLogger = finalConfig.css?.preprocessorOptions?.scss?.logger;

      sassLogger.warn('Using / for division is deprecated.', {
        deprecation: true,
        deprecationType: { id: 'slash-div' },
        span: {
          url: pathToFileURL(stylesheet),
          start: { line: 0 },
        },
      });
      reporter.configResolved(finalConfig);

      let report = '';
      const originalWrite = process.stdout.write;
      process.stdout.write = (chunk) => {
        report += String(chunk);
        return true;
      };
      try {
        reporter.closeBundle();
      } finally {
        process.stdout.write = originalWrite;
      }

      process.chdir(repoRoot);
      rmSync(projectRoot, { recursive: true, force: true });
      console.log(JSON.stringify({ report }));
    `;
    const output = execFileSync(
      process.execPath,
      ['--input-type=module', '--eval', script],
      {
        env: {
          ...process.env,
          EMULSIFY_STRICT_ASSETS: '0',
          EMULSIFY_VERBOSE: '0',
        },
      },
    );
    const { report } = JSON.parse(output.toString());

    expect(report).toContain('1 sass deprecation');
    expect(report).toContain('components/card/card.scss');
    expect(report).toContain('slash-div');
    expect(report).toContain('npx sass-migrator division');
  });

  it('serves generated dist assets that appear after Storybook config loads', async () => {
    const script = `
      const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
      const { once } = await import('node:events');
      const { createServer } = await import('node:http');
      const { tmpdir } = await import('node:os');
      const path = await import('node:path');
      const { pathToFileURL } = await import('node:url');

      const repoRoot = process.cwd();
      const projectRoot = mkdtempSync(path.join(tmpdir(), 'emulsify-storybook-'));
      process.chdir(projectRoot);

      const { default: config } = await import(
        pathToFileURL(path.join(repoRoot, '.storybook/main.js')).href
      );
      const finalConfig = await config.viteFinal({
        mode: 'development',
        server: {
          fs: {
            allow: [],
          },
        },
        optimizeDeps: {},
      });
      const plugin = finalConfig.plugins.find(
        (item) => item && item.name === 'emulsify-generated-dist-files',
      );
      let middleware;
      // Capture the middleware directly so the test can exercise late dist files.
      plugin.configureServer({
        middlewares: {
          use(fn) {
            middleware = fn;
          },
        },
        watcher: {
          add() {},
          on() {},
        },
      });

      mkdirSync(path.join(projectRoot, 'dist/assets'), { recursive: true });
      writeFileSync(path.join(projectRoot, 'dist/assets/icons.svg'), '<svg></svg>');

      let callsToNext = 0;
      const server = createServer((req, res) => {
        middleware(req, res, () => {
          callsToNext++;
          res.writeHead(404).end();
        });
      });
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');

      try {
        const results = [];
        for (const url of ['/assets/icons.svg', '/icons.svg']) {
          const previousCalls = callsToNext;
          const response = await fetch('http://127.0.0.1:' + server.address().port + url);
          results.push({
            body: await response.text(),
            contentType: response.headers.get('Content-Type'),
            nextCalled: callsToNext !== previousCalls,
            url,
          });
        }

        console.log(JSON.stringify({ results, staticDirs: config.staticDirs }));
      } finally {
        await new Promise((resolve) => server.close(resolve));
        process.chdir(repoRoot);
        rmSync(projectRoot, { recursive: true, force: true });
      }
    `;
    const output = execFileSync(process.execPath, [
      '--input-type=module',
      '--eval',
      script,
    ]);
    const result = JSON.parse(output.toString());

    expect(result.staticDirs).toEqual([themeAssets]);
    expect(result.results).toEqual([
      {
        body: '<svg></svg>',
        contentType: 'image/svg+xml; charset=utf-8',
        nextCalled: false,
        url: '/assets/icons.svg',
      },
      {
        body: '<svg></svg>',
        contentType: 'image/svg+xml; charset=utf-8',
        nextCalled: false,
        url: '/icons.svg',
      },
    ]);
  });

  it('loads the original axe rule list only when the preview requests it', () => {
    const script = `
      const { createRequire } = await import('node:module');
      const { default: config } = await import('./.storybook/main.js');
      const finalConfig = await config.viteFinal({ mode: 'production' });
      const id = 'virtual:emulsify-axe-rules';
      const plugin = finalConfig.plugins.find(({ name }) => name === 'emulsify-axe-rules');
      if (!plugin) throw new Error('The axe rules virtual module plugin is missing');
      const resolved = plugin.resolveId(id);
      const requireFromPreview = createRequire(new URL('./.storybook/preview.js', import.meta.url));
      const axePath = requireFromPreview.resolve('axe-core');
      const unrelatedSource = plugin.load('axe-core');
      const loadedBeforeRequest = Object.hasOwn(requireFromPreview.cache, axePath);
      const source = plugin.load(resolved);
      const loadedAfterRequest = Object.hasOwn(requireFromPreview.cache, axePath);
      const { axeRules } = await import('data:text/javascript,' + encodeURIComponent(source));

      const { getRules } = requireFromPreview('axe-core');
      const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
      const expected = getRules().map((rule) =>
        tags.some((tag) => rule.tags.includes(tag))
          ? { id: rule.ruleId, enabled: true }
          : { id: rule.ruleId, enabled: false },
      );
      console.log(JSON.stringify({
        resolved,
        axeRules,
        expected,
        unrelatedResolution: plugin.resolveId('axe-core'),
        unrelatedSource,
        loadedBeforeRequest,
        loadedAfterRequest,
      }));
    `;
    const output = execFileSync(process.execPath, [
      '--input-type=module',
      '--eval',
      script,
    ]);
    const result = JSON.parse(output.toString());

    expect(result.resolved).toBe('\0virtual:emulsify-axe-rules');
    expect(result.loadedBeforeRequest).toBe(false);
    expect(result.loadedAfterRequest).toBe(true);
    expect(result.axeRules).toEqual(result.expected);
    expect(result.unrelatedResolution).toBeNull();
    expect(result.unrelatedSource).toBeNull();
  });

  it('transforms JSX only in project JavaScript before Vite parses it', () => {
    const script = `
      import { join } from 'node:path';
      import config from './.storybook/main.js';
      const { plugins } = await config.viteFinal({ mode: 'development' });
      const plugin = plugins.find(({ name }) => name === 'emulsify-storybook-jsx');
      const file = join(process.cwd(), 'src', 'example.js');
      const jsx = 'export const Decorator = Story => <Story />;';
      const transformed = await plugin.transform(jsx, file + '?t=1');
      const fragment = await plugin.transform('export const view = <>text</>;', file);
      const ignored = await Promise.all([
        plugin.transform('export const text = "<h2>Example</h2>";', file),
        plugin.transform('/* <Story /> */ export const less = (a,b) => a<b;', file),
        plugin.transform(jsx, file + 'x'),
        plugin.transform(jsx, join(process.cwd(), 'node_modules', 'dep', 'a.js')),
        plugin.transform(jsx, join(process.cwd() + '-other', 'a.js')),
        plugin.transform(jsx, 'virtual:story.js'),
      ]);
      console.log(JSON.stringify({
        enforce: plugin.enforce,
        element: transformed.code,
        fragment: fragment.code,
        ignored: ignored.every(result => result === null),
      }));
    `;
    const output = execFileSync(process.execPath, [
      '--input-type=module',
      '--eval',
      script,
    ]);
    expect(JSON.parse(output.toString())).toEqual({
      enforce: 'pre',
      element: expect.stringContaining('react/jsx-runtime'),
      fragment: expect.stringContaining('react/jsx-runtime'),
      ignored: true,
    });
  });

  // Keep Core virtual modules available to Vite after prebundling.
  it('dedupes React runtime modules in the final Vite config', async () => {
    const script = `
      const { default: config } = await import('./.storybook/main.js');
      const finalConfig = await config.viteFinal({
        mode: 'development',
        resolve: {
          dedupe: ['example', 'react'],
        },
        optimizeDeps: {
          include: ['example-dep', 'react'],
        },
        server: {
          fs: {
            allow: [],
          },
        },
      });
      console.log(JSON.stringify({
        dedupe: finalConfig.resolve.dedupe,
        include: finalConfig.optimizeDeps.include,
        exclude: finalConfig.optimizeDeps.exclude,
        pluginNames: finalConfig.plugins.map((plugin) => plugin.name),
        optimizerPluginNames:
          finalConfig.optimizeDeps.rolldownOptions.plugins.map(
            (plugin) => plugin.name,
          ),
        moduleTypes: finalConfig.optimizeDeps.rolldownOptions.moduleTypes,
        usesDeprecatedEsbuildOptions:
          finalConfig.optimizeDeps.esbuildOptions !== undefined,
      }));
    `;
    const output = execFileSync(process.execPath, [
      '--input-type=module',
      '--eval',
      script,
    ]);
    const finalConfig = JSON.parse(output.toString());

    expect(finalConfig.dedupe).toEqual([
      'example',
      'react',
      'react-dom',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
    ]);
    expect(finalConfig.include).toEqual([
      'example-dep',
      'react',
      'twig',
      '@emulsify/core/extensions/twig',
      'react-dom',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
    ]);
    expect(finalConfig.exclude).toEqual([
      'virtual:emulsify-axe-rules',
      'virtual:emulsify-skins',
      'virtual:emulsify-twig-globs',
      'virtual:emulsify-twig-asset-sources',
      'virtual:emulsify-twig-asset-source-runtime',
      'virtual:emulsify-twig-extension-installers',
      '@emulsify/core/storybook/twig/source-function',
      '@emulsify/core/storybook/twig/source',
      '@emulsify/core/storybook/twig/resolver',
    ]);
    expect(finalConfig.optimizerPluginNames).toContain(
      'emulsify-storybook-virtual-modules',
    );
    expect(finalConfig.optimizerPluginNames).toContain(
      'emulsify-twig-browser-modules',
    );
    expect(finalConfig.pluginNames).toContain('emulsify-twig-browser-modules');
    expect(finalConfig.pluginNames).toContain('emulsify-storybook-skins');
    expect(finalConfig.moduleTypes).toEqual({ '.js': 'jsx' });
    // Vite 8 optimizes with Rolldown; setting esbuildOptions logs a deprecation.
    expect(finalConfig.usesDeprecatedEsbuildOptions).toBe(false);
  });
});
