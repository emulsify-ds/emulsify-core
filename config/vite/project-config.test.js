/**
 * @file Tests for normalized Emulsify project configuration.
 */

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  resetProjectConfigCache,
  resolveProjectConfig,
} from './project-config.js';

const makeTempProject = () => mkdtempSync(join(tmpdir(), 'emulsify-core-'));

const writeProjectConfig = (projectDir, config) => {
  writeFileSync(
    join(projectDir, 'project.emulsify.json'),
    JSON.stringify(config, null, 2),
  );
};

describe('resolveProjectConfig', () => {
  let projectDir;

  beforeEach(() => {
    resetProjectConfigCache();
  });

  afterEach(() => {
    if (projectDir) {
      rmSync(projectDir, { recursive: true, force: true });
    }
    resetProjectConfigCache();
  });

  it.each([null, 1, 'true', {}, ['*.json', false]])(
    'rejects an invalid storybook value %j and names its root',
    (storybook) => {
      projectDir = makeTempProject();
      mkdirSync(join(projectDir, 'views'));
      writeProjectConfig(projectDir, {
        variant: {
          structureImplementations: [
            { name: 'pages', directory: 'views', storybook },
          ],
        },
      });
      expect(() => resolveProjectConfig(projectDir, {})).toThrow(
        /storybook.*pages/,
      );
    },
  );

  it('keeps Storybook-only roots in story discovery and Twig namespaces', () => {
    projectDir = makeTempProject();
    const roots = [true, false, ['**/*.json', 'missing/*.twig'], []].map(
      (storybook, i) => ({
        name: 'root-' + i,
        directory: 'views-' + i,
        storybook,
      }),
    );
    for (const root of roots) mkdirSync(join(projectDir, root.directory));
    writeProjectConfig(projectDir, {
      variant: { structureImplementations: roots },
    });
    const env = resolveProjectConfig(projectDir, {});
    expect(env.structureImplementations.map((root) => root.storybook)).toEqual(
      roots.map((root) => root.storybook),
    );
    expect(env.projectStructure.storyRoots).toEqual(
      roots.map((root) => join(projectDir, root.directory)),
    );
    expect(env.namespaceRoots['root-0']).toBe(join(projectDir, 'views-0'));
  });

  it('normalizes Drupal project config with SDC enabled', () => {
    projectDir = makeTempProject();
    mkdirSync(join(projectDir, 'src/components'), { recursive: true });
    writeProjectConfig(projectDir, {
      project: {
        platform: 'drupal',
        name: 'whisk',
        machineName: 'whisk',
        singleDirectoryComponents: true,
      },
    });

    const env = resolveProjectConfig(projectDir, {});

    expect(env).toMatchObject({
      projectDir,
      platform: 'drupal',
      machineName: 'whisk',
      srcExists: true,
      srcDir: join(projectDir, 'src'),
      singleDirectoryComponents: true,
      SDC: true,
      structureOverrides: false,
      outputStrategy: 'drupal-sdc',
      outputMode: 'drupal-sdc',
    });
    expect(env.componentRoots).toEqual([join(projectDir, 'src/components')]);
    expect(env.namespaceRoots.components).toBe(
      join(projectDir, 'src/components'),
    );
    expect(env.projectStructure).toMatchObject({
      componentRoots: [join(projectDir, 'src/components')],
      globalRoots: [join(projectDir, 'src')],
      storyRoots: [join(projectDir, 'src')],
      mirrorComponentOutput: true,
    });
    expect(env.platformAdapter).toMatchObject({
      name: 'drupal',
      storybook: {
        loadDrupalBehaviorShim: true,
        attachDrupalBehaviors: true,
        registerDrupalTwigFilters: true,
      },
      build: {
        mirrorDistComponentsToRoot: true,
      },
    });
  });

  it('normalizes none project config without platform-specific behavior', () => {
    projectDir = makeTempProject();
    mkdirSync(join(projectDir, 'components'), { recursive: true });
    writeProjectConfig(projectDir, {
      project: {
        platform: 'none',
        name: 'starter',
        machineName: 'starter',
      },
    });

    const env = resolveProjectConfig(projectDir, {});

    expect(env).toMatchObject({
      platform: 'none',
      machineName: 'starter',
      srcExists: false,
      srcDir: join(projectDir, 'components'),
      singleDirectoryComponents: false,
      SDC: false,
      outputStrategy: 'dist',
    });
    expect(env.platformAdapter).toMatchObject({
      name: 'none',
      storybook: {
        loadDrupalBehaviorShim: false,
        attachDrupalBehaviors: false,
        registerDrupalTwigFilters: false,
      },
      build: {
        mirrorDistComponentsToRoot: false,
      },
    });
    expect(env.projectStructure).toMatchObject({
      componentRoots: [join(projectDir, 'components')],
      globalRoots: [],
      storyRoots: [join(projectDir, 'components')],
      mirrorComponentOutput: false,
    });
  });

  it('normalizes WordPress project config without Drupal behavior', () => {
    projectDir = makeTempProject();
    mkdirSync(join(projectDir, 'src/components'), { recursive: true });
    writeProjectConfig(projectDir, {
      project: {
        platform: 'wordpress',
        name: 'whisk',
        machineName: 'whisk',
      },
    });

    const env = resolveProjectConfig(projectDir, {});

    expect(env).toMatchObject({
      projectDir,
      platform: 'wordpress',
      machineName: 'whisk',
      srcExists: true,
      srcDir: join(projectDir, 'src'),
      singleDirectoryComponents: false,
      SDC: false,
      outputStrategy: 'dist',
      outputMode: 'dist',
    });
    expect(env.componentRoots).toEqual([join(projectDir, 'src/components')]);
    expect(env.namespaceRoots.components).toBe(
      join(projectDir, 'src/components'),
    );
    expect(env.projectStructure).toMatchObject({
      componentRoots: [join(projectDir, 'src/components')],
      globalRoots: [join(projectDir, 'src')],
      storyRoots: [join(projectDir, 'src')],
      outputStrategy: 'dist',
      outputMode: 'dist',
      mirrorComponentOutput: false,
    });
    expect(env.platformAdapter).toMatchObject({
      name: 'wordpress',
      outputStrategy: 'dist',
      storybook: {
        loadDrupalBehaviorShim: false,
        attachDrupalBehaviors: false,
        registerDrupalTwigFilters: false,
        loadMirroredComponentCss: false,
      },
      build: {
        mirrorDistComponentsToRoot: false,
      },
    });
  });

  it('has no configured asset roots by default', () => {
    projectDir = makeTempProject();
    writeProjectConfig(projectDir, {
      project: {
        platform: 'none',
      },
    });

    const env = resolveProjectConfig(projectDir, {});

    expect(env.assetRoots).toEqual([]);
    expect(env.projectStructure.assetRoots).toEqual(env.assetRoots);
    expect(env.ignoredAssetRoots).toEqual([]);
  });

  it('normalizes multiple configured asset roots relative to the project root', () => {
    projectDir = makeTempProject();
    mkdirSync(join(projectDir, 'design/assets'), { recursive: true });
    mkdirSync(join(projectDir, 'public/static'), { recursive: true });
    writeProjectConfig(projectDir, {
      project: {
        platform: 'none',
      },
      projectStructure: {
        assetRoots: ['./design/assets', 'public/static'],
      },
    });

    const env = resolveProjectConfig(projectDir, {});

    expect(env.projectStructure.assetRoots).toEqual([
      join(projectDir, 'design/assets'),
      join(projectDir, 'public/static'),
    ]);
  });

  it('deduplicates configured asset roots', () => {
    projectDir = makeTempProject();
    writeProjectConfig(projectDir, {
      project: {
        platform: 'none',
      },
      projectStructure: {
        assetRoots: ['./assets', 'assets', './src/assets', 'custom', 'custom/'],
      },
    });

    const env = resolveProjectConfig(projectDir, {});

    expect(env.projectStructure.assetRoots).toEqual([
      join(projectDir, 'assets'),
      join(projectDir, 'src/assets'),
      join(projectDir, 'custom'),
    ]);
  });

  it('ignores asset roots that escape the project root', () => {
    projectDir = makeTempProject();
    writeProjectConfig(projectDir, {
      project: {
        platform: 'none',
      },
      projectStructure: {
        assetRoots: ['../outside', './assets'],
      },
    });

    const env = resolveProjectConfig(projectDir, {});

    expect(env.projectStructure.assetRoots).toEqual([
      join(projectDir, 'assets'),
    ]);
    expect(env.ignoredAssetRoots).toEqual(['../outside']);
  });

  it('keeps existing configs without public asset roots backward compatible', () => {
    projectDir = makeTempProject();
    mkdirSync(join(projectDir, 'components'), { recursive: true });
    writeProjectConfig(projectDir, {
      project: {
        platform: 'generic',
      },
    });

    const env = resolveProjectConfig(projectDir, {});

    expect(env.platform).toBe('none');
    expect(env.projectStructure.assetRoots).toEqual([]);
    expect(env.ignoredAssetRoots).toEqual([]);
  });

  it('supports legacy generic platform config as none', () => {
    projectDir = makeTempProject();
    mkdirSync(join(projectDir, 'components'), { recursive: true });
    writeProjectConfig(projectDir, {
      project: {
        platform: 'generic',
      },
    });

    const env = resolveProjectConfig(projectDir, {});

    expect(env.platform).toBe('none');
    expect(env.platformAdapter.name).toBe('none');
    expect(env.platformAdapter.build.mirrorDistComponentsToRoot).toBe(false);
  });

  it('normalizes multiple named variant structure implementations', () => {
    projectDir = makeTempProject();
    for (const directory of [
      'src/components',
      'src/foundation',
      'src/layout',
      'src/tokens',
    ]) {
      mkdirSync(join(projectDir, directory), { recursive: true });
    }
    writeProjectConfig(projectDir, {
      project: {
        platform: 'drupal',
        name: 'emulsify-ui-kit',
        machineName: 'emulsify-ui-kit',
      },
      variant: {
        platform: 'drupal',
        structureImplementations: [
          { name: 'components', directory: './src/components/' },
          { name: ' Foundation ', directory: './src/foundation/' },
          { name: 'layout', directory: './src/layout/' },
          { name: 'tokens', directory: './src/tokens/' },
        ],
      },
    });

    const env = resolveProjectConfig(projectDir, {});
    const expectedRoots = [
      join(projectDir, 'src/components'),
      join(projectDir, 'src/foundation'),
      join(projectDir, 'src/layout'),
      join(projectDir, 'src/tokens'),
    ];

    expect(env.structureOverrides).toBe(true);
    expect(env.structureImplementations).toEqual([
      { name: 'components', directory: expectedRoots[0] },
      { name: 'foundation', directory: expectedRoots[1] },
      { name: 'layout', directory: expectedRoots[2] },
      { name: 'tokens', directory: expectedRoots[3] },
    ]);
    expect(env.structureRoots).toEqual(expectedRoots);
    expect(env.componentRoots).toEqual(expectedRoots);
    expect(env.namespaceRoots).toEqual({
      components: expectedRoots[0],
      foundation: expectedRoots[1],
      layout: expectedRoots[2],
      tokens: expectedRoots[3],
    });
    expect(env.projectStructure.storyRoots).toEqual(expectedRoots);
  });

  it('reports malformed project JSON and retains the diagnostic with cached defaults', () => {
    projectDir = makeTempProject();
    const path = join(projectDir, 'project.emulsify.json');
    writeFileSync(
      path,
      '{\n  "project": { "platform": "drupal", "singleDirectoryComponents": true, }\n}',
    );

    const config = resolveProjectConfig(projectDir, {});

    expect(config).toMatchObject({
      platform: 'none',
      SDC: false,
      outputStrategy: 'dist',
      projectConfig: {},
      projectConfigError: {
        path,
        message: expect.stringContaining('(line 2 column 73)'),
        line: 2,
        column: 73,
      },
    });
    expect(resolveProjectConfig(projectDir, {})).toBe(config);
  });

  it('reports an empty project config without inventing a parse location', () => {
    projectDir = makeTempProject();
    const path = join(projectDir, 'project.emulsify.json');
    writeFileSync(path, '');

    expect(resolveProjectConfig(projectDir, {}).projectConfigError).toEqual({
      path,
      message: 'Unexpected end of JSON input',
    });
  });

  it('reports a project config path that cannot be read as a file', () => {
    projectDir = makeTempProject();
    const path = join(projectDir, 'project.emulsify.json');
    mkdirSync(path);

    expect(resolveProjectConfig(projectDir, {}).projectConfigError).toEqual({
      path,
      message: expect.stringContaining('EISDIR'),
    });
  });

  it('memoizes normalized config for the same project and env', () => {
    projectDir = makeTempProject();
    mkdirSync(join(projectDir, 'src/components'), { recursive: true });

    const first = resolveProjectConfig(projectDir, {});
    const second = resolveProjectConfig(projectDir, {});

    expect(second).toBe(first);
    expect(first).not.toHaveProperty('projectConfigError');
  });

  it('lets EMULSIFY_PLATFORM override project and variant platform config', () => {
    projectDir = makeTempProject();
    writeProjectConfig(projectDir, {
      project: {
        platform: 'drupal',
        machineName: 'override-test',
      },
      variant: {
        platform: 'drupal',
      },
    });

    const env = resolveProjectConfig(projectDir, {
      EMULSIFY_PLATFORM: 'none',
    });

    expect(env.platform).toBe('none');
    expect(env.platformAdapter.name).toBe('none');
    expect(env.platformAdapter.build.mirrorDistComponentsToRoot).toBe(false);
  });

  it('supports legacy generic platform env override as none', () => {
    projectDir = makeTempProject();
    writeProjectConfig(projectDir, {
      project: {
        platform: 'drupal',
      },
    });

    const env = resolveProjectConfig(projectDir, {
      EMULSIFY_PLATFORM: 'generic',
    });

    expect(env.platform).toBe('none');
    expect(env.platformAdapter.name).toBe('none');
  });

  it('does not share cache entries between explicit none overrides and project defaults', () => {
    projectDir = makeTempProject();
    writeProjectConfig(projectDir, {
      project: {
        platform: 'drupal',
      },
    });

    const overridden = resolveProjectConfig(projectDir, {
      EMULSIFY_PLATFORM: 'generic',
    });
    const fromProjectConfig = resolveProjectConfig(projectDir, {});

    expect(overridden.platform).toBe('none');
    expect(fromProjectConfig.platform).toBe('drupal');
  });

  it('ignores unsafe structure implementation paths', () => {
    projectDir = makeTempProject();
    mkdirSync(join(projectDir, 'src/components'), { recursive: true });
    writeProjectConfig(projectDir, {
      project: {
        platform: 'none',
      },
      variant: {
        structureImplementations: [
          { name: 'unsafeRelative', directory: '../outside' },
          { name: 'unsafeAbsolute', directory: '/tmp/outside' },
          { name: 'components', directory: './src/components' },
        ],
      },
    });

    const env = resolveProjectConfig(projectDir, {});

    expect(env.structureImplementations).toEqual([
      {
        name: 'components',
        directory: join(projectDir, 'src/components'),
      },
    ]);
    expect(env.structureRoots).toEqual([join(projectDir, 'src/components')]);
    expect(env.namespaceRoots).toEqual({
      components: join(projectDir, 'src/components'),
    });
  });

  it.each(['.', '..', '../escape', 'foo/bar', 'foo\\bar', 'C:escape'])(
    'rejects path-like structure implementation name %s',
    (name) => {
      projectDir = makeTempProject();
      mkdirSync(join(projectDir, 'src/foundation'), { recursive: true });
      writeProjectConfig(projectDir, {
        project: {
          platform: 'none',
        },
        variant: {
          structureImplementations: [{ name, directory: './src/foundation' }],
        },
      });

      expect(() => resolveProjectConfig(projectDir, {})).toThrow(
        /Invalid variant\.structureImplementations\[0\]\.name .*expected a single path segment/,
      );
    },
  );

  it.each([
    { label: 'NUL', name: 'foo\u0000bar' },
    { label: 'newline', name: 'foo\nbar' },
    { label: 'trailing tab', name: 'foobar\t' },
    { label: 'DEL', name: 'foo\u007fbar' },
    { label: 'C1 control', name: 'foo\u0085bar' },
  ])('rejects $label in a structure implementation name', ({ name }) => {
    projectDir = makeTempProject();
    mkdirSync(join(projectDir, 'src/foundation'), { recursive: true });
    writeProjectConfig(projectDir, {
      project: {
        platform: 'none',
      },
      variant: {
        structureImplementations: [{ name, directory: './src/foundation' }],
      },
    });

    expect(() => resolveProjectConfig(projectDir, {})).toThrow(
      /Invalid variant\.structureImplementations\[0\]\.name .*without control characters/,
    );
  });

  it.each(['card', 'CARD', '\uFEFFcard'])(
    'rejects structure name %p when it collides after identifier normalization',
    (name) => {
      projectDir = makeTempProject();
      mkdirSync(join(projectDir, 'src/card'), { recursive: true });
      mkdirSync(join(projectDir, 'src/alternate-card'), { recursive: true });
      writeProjectConfig(projectDir, {
        project: {
          platform: 'none',
        },
        variant: {
          structureImplementations: [
            { name: 'Card', directory: './src/card' },
            { name, directory: './src/alternate-card' },
          ],
        },
      });

      expect(() => resolveProjectConfig(projectDir, {})).toThrow(
        /structureImplementations\[1\]\.name .*normalized name "card" duplicates variant\.structureImplementations\[0\]\.name/,
      );
    },
  );

  it('normalizes documented assets.roots into project structure asset roots', () => {
    projectDir = makeTempProject();
    mkdirSync(join(projectDir, 'design-system/assets'), {
      recursive: true,
    });
    mkdirSync(join(projectDir, 'prototype-assets'), { recursive: true });
    writeProjectConfig(projectDir, {
      project: {
        platform: 'none',
      },
      assets: {
        roots: ['./design-system/assets/', './prototype-assets'],
      },
    });

    const env = resolveProjectConfig(projectDir, {});
    const expectedRoots = [
      join(projectDir, 'design-system/assets'),
      join(projectDir, 'prototype-assets'),
    ];

    expect(env.assetRoots).toEqual(expectedRoots);
    expect(env.projectStructure.assetRoots).toEqual(expectedRoots);
  });

  it('keeps build output self-contained by default', () => {
    projectDir = makeTempProject();
    writeProjectConfig(projectDir, {
      project: { platform: 'none' },
    });

    const env = resolveProjectConfig(projectDir, {});

    expect(env.selfContainedOutput).toBe(true);
    expect(env.projectStructure.selfContainedOutput).toBe(true);
  });

  it('reads assets.selfContainedOutput from project config', () => {
    projectDir = makeTempProject();
    writeProjectConfig(projectDir, {
      project: { platform: 'none' },
      assets: { selfContainedOutput: false },
    });

    const env = resolveProjectConfig(projectDir, {});

    expect(env.selfContainedOutput).toBe(false);
    expect(env.projectStructure.selfContainedOutput).toBe(false);
  });

  it.each(['0', 'false', 'off', 'no'])(
    'accepts EMULSIFY_SELF_CONTAINED_OUTPUT=%s as false',
    (override) => {
      projectDir = makeTempProject();
      writeProjectConfig(projectDir, {
        project: { platform: 'none' },
      });

      const env = resolveProjectConfig(projectDir, {
        EMULSIFY_SELF_CONTAINED_OUTPUT: override,
      });

      expect(env.selfContainedOutput).toBe(false);
      expect(env.projectStructure.selfContainedOutput).toBe(false);
    },
  );

  it('lets the environment enable self-contained output and keeps overrides in separate cache entries', () => {
    projectDir = makeTempProject();
    writeProjectConfig(projectDir, {
      project: { platform: 'none' },
      assets: { selfContainedOutput: false },
    });

    const enabled = resolveProjectConfig(projectDir, {
      EMULSIFY_SELF_CONTAINED_OUTPUT: 'true',
    });
    const disabled = resolveProjectConfig(projectDir, {
      EMULSIFY_SELF_CONTAINED_OUTPUT: 'off',
    });

    expect(enabled).not.toBe(disabled);
    expect(enabled.selfContainedOutput).toBe(true);
    expect(enabled.projectStructure.selfContainedOutput).toBe(true);
    expect(disabled.selfContainedOutput).toBe(false);
    expect(disabled.projectStructure.selfContainedOutput).toBe(false);
  });

  it('ignores unsafe asset root paths', () => {
    projectDir = makeTempProject();
    mkdirSync(join(projectDir, 'src/assets'), { recursive: true });
    writeProjectConfig(projectDir, {
      project: {
        platform: 'none',
      },
      assets: {
        roots: [
          '../shared-assets',
          '/tmp/outside-assets',
          './src/assets',
          './src/assets',
          '',
          42,
        ],
      },
    });

    const env = resolveProjectConfig(projectDir, {});

    expect(env.assetRoots).toEqual([join(projectDir, 'src/assets')]);
    expect(env.projectStructure.assetRoots).toEqual([
      join(projectDir, 'src/assets'),
    ]);
  });
});
