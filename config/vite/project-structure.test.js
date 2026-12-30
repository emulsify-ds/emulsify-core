/**
 * @file Tests for shared project structure resolution.
 */

import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import {
  compiledAssetOutputPath,
  copiedComponentOutputPath,
  copiedGlobalOutputPath,
  sourceAssetOutputPath,
  isMirroredComponentPath,
  resetProjectStructureCache,
  resolveProjectStructure,
  sdcComponentOutputPath,
} from './project-structure.js';
import { getPlatformAdapter } from './platforms.js';

const makeTempProject = () => mkdtempSync(join(tmpdir(), 'emulsify-core-'));

describe('Drupal SDC directory lookups', () => {
  const outer = {
    directory: join(tmpdir(), 'card'),
    output: 'components/card',
  };
  const inner = {
    directory: join(outer.directory, 'badge'),
    output: 'components/badge',
  };

  it('uses the nearest component for files in nested directories', () => {
    const structure = {
      mirrorComponentOutput: true,
      sdcDirectories: [inner, outer],
    };
    const file = join(inner.directory, 'icons', 'new.svg');

    expect(sdcComponentOutputPath(file, structure)).toBe(
      'components/badge/icons/new.svg',
    );
    expect(
      isMirroredComponentPath('components/badge/icons/new.svg', structure),
    ).toBe(true);
  });

  it('matches descendants only, including when names share a prefix', () => {
    const structure = { mirrorComponentOutput: true, sdcDirectories: [outer] };

    expect(
      sdcComponentOutputPath(join(tmpdir(), 'card-grid', 'card.js'), structure),
    ).toBeUndefined();
    expect(sdcComponentOutputPath(outer.directory, structure)).toBeUndefined();
    expect(
      isMirroredComponentPath('components/card-grid/card.js', structure),
    ).toBe(false);
    expect(isMirroredComponentPath(outer.output, structure)).toBe(false);
  });

  it('refreshes both lookups when a watch build replaces the directories', () => {
    const structure = { mirrorComponentOutput: true, sdcDirectories: [outer] };
    const file = join(inner.directory, 'badge.twig');
    const original = 'components/card/badge/badge.twig';
    const replacement = 'components/badge/badge.twig';

    expect(sdcComponentOutputPath(file, structure)).toBe(original);
    expect(isMirroredComponentPath(original, structure)).toBe(true);

    structure.sdcDirectories = [inner];
    expect(sdcComponentOutputPath(file, structure)).toBe(replacement);
    expect(isMirroredComponentPath(original, structure)).toBe(false);
    expect(isMirroredComponentPath(replacement, structure)).toBe(true);
  });

  it('avoids scanning 1,000 records again for either lookup', () => {
    let reads = 0;
    const sdcDirectories = Array.from({ length: 1000 }, (_, i) => ({
      get directory() {
        reads += 1;
        return join(tmpdir(), `card-${i}`);
      },
      get output() {
        reads += 1;
        return `components/card-${i}`;
      },
    }));
    const structure = { mirrorComponentOutput: true, sdcDirectories };

    // Allow one pass to build the shared index, then count reads for the last record.
    sdcComponentOutputPath(join(tmpdir(), 'card-0', 'first.js'), structure);
    reads = 0;
    const output = 'components/card-999/last.js';
    expect(
      sdcComponentOutputPath(join(tmpdir(), 'card-999', 'last.js'), structure),
    ).toBe(output);
    expect(isMirroredComponentPath(output, structure)).toBe(true);
    expect(reads).toBeLessThanOrEqual(2);
  });
});

describe('resolveProjectStructure', () => {
  const projectDirs = [];

  beforeEach(() => {
    resetProjectStructureCache();
  });

  afterEach(() => {
    for (const projectDir of projectDirs) {
      rmSync(projectDir, { recursive: true, force: true });
    }
    projectDirs.length = 0;
    resetProjectStructureCache();
  });

  const makeEnv = () => {
    const projectDir = makeTempProject();
    projectDirs.push(projectDir);
    mkdirSync(join(projectDir, 'src/components'), { recursive: true });

    return {
      projectDir,
      srcDir: join(projectDir, 'src'),
      srcExists: true,
    };
  };

  it('memoizes the resolved structure for the same env object', () => {
    const env = makeEnv();
    const first = resolveProjectStructure(env);
    const second = resolveProjectStructure(env);

    expect(second).toBe(first);
  });

  it('keeps different env objects independent', () => {
    const firstEnv = makeEnv();
    const first = resolveProjectStructure(firstEnv);
    const firstProjectDir = firstEnv.projectDir;
    const secondEnv = makeEnv();
    const second = resolveProjectStructure(secondEnv);

    expect(second).not.toBe(first);
    expect(first.componentRoots).toEqual([
      join(firstProjectDir, 'src/components'),
    ]);
    expect(second.componentRoots).toEqual([
      join(secondEnv.projectDir, 'src/components'),
    ]);
  });

  it('memoizes the default environment fallback', () => {
    const first = resolveProjectStructure();
    const second = resolveProjectStructure();

    expect(second).toBe(first);
  });

  it('includes normalized asset roots in the project structure model', () => {
    const env = makeEnv();
    env.assetRoots = ['./src/assets', join(env.projectDir, 'design/assets')];

    const structure = resolveProjectStructure(env);

    expect(structure.assetRoots).toEqual([
      join(env.projectDir, 'src/assets'),
      join(env.projectDir, 'design/assets'),
    ]);
  });

  it('defaults build output self-containment on', () => {
    const structure = resolveProjectStructure(makeEnv());

    expect(structure.selfContainedOutput).toBe(true);
  });

  it('honors an explicit self-contained output opt-out', () => {
    const env = makeEnv();
    env.selfContainedOutput = false;

    const structure = resolveProjectStructure(env);

    expect(structure.selfContainedOutput).toBe(false);
  });

  it('ignores unsafe asset roots in the project structure model', () => {
    const env = makeEnv();
    env.assetRoots = [
      '../shared-assets',
      '/tmp/outside-assets',
      './src/assets',
      './src/assets',
    ];

    const structure = resolveProjectStructure(env);

    expect(structure.assetRoots).toEqual([join(env.projectDir, 'src/assets')]);
  });

  it.each([
    ['wordpress', 'global/'],
    ['none', ''],
    ['drupal', ''],
  ])('routes discovered %s globals consistently', (platform, prefix) => {
    const env = makeEnv();
    const structure = resolveProjectStructure({
      ...env,
      platformAdapter: getPlatformAdapter(platform),
    });
    const source = (file) => join(env.srcDir, file);
    expect(
      compiledAssetOutputPath(
        source('foundation/type.scss'),
        'css',
        structure,
        env,
      ),
    ).toBe(`${prefix}foundation/type__style`);
    expect(
      compiledAssetOutputPath(
        source('global/editor/editor.js'),
        'js',
        structure,
        env,
      ),
    ).toBe('global/editor/editor');
    expect(copiedGlobalOutputPath(source('layout/page.twig'), structure)).toBe(
      `${prefix}layout/page.twig`,
    );
    expect(
      sourceAssetOutputPath(source('global-icons/icon.svg'), structure),
    ).toBe(`${prefix}global-icons/icon.svg`);
    expect(sourceAssetOutputPath(source('base/sb-mark.svg'), structure)).toBe(
      'storybook/base/sb-mark.svg',
    );
  });

  it('keeps declared WordPress roots at their named output paths', () => {
    const env = makeEnv();
    const directory = join(env.srcDir, 'foundation');
    const structure = resolveProjectStructure({
      ...env,
      platformAdapter: getPlatformAdapter('wordpress'),
      structureImplementations: [{ name: 'theme', directory }],
    });
    expect(
      compiledAssetOutputPath(
        join(directory, 'type.scss'),
        'css',
        structure,
        env,
      ),
    ).toBe('theme/type__style');
    expect(sourceAssetOutputPath(join(directory, 'type.svg'), structure)).toBe(
      'theme/type.svg',
    );
  });

  it('keeps Storybook-only files out of Drupal SDC discovery and staging', () => {
    const env = makeEnv();
    const directory = join(env.srcDir, 'components');
    const card = join(directory, 'card');
    const demo = join(directory, 'demo');
    mkdirSync(card);
    mkdirSync(demo);
    writeFileSync(join(card, 'card.component.yml'), 'name: Card');
    writeFileSync(join(demo, 'demo.component.yml'), 'name: Demo');
    const structure = resolveProjectStructure({
      ...env,
      SDC: true,
      platformAdapter: getPlatformAdapter('drupal'),
      structureImplementations: [
        {
          name: 'components',
          directory,
          storybook: ['demo/*.component.yml', './card/sample.*'],
        },
      ],
    });

    expect(structure.storyRoots).toContain(directory);
    expect(structure.namespaceRoots.components).toBe(directory);
    expect(
      copiedComponentOutputPath(join(card, 'sample.twig'), structure),
    ).toBeNull();
    expect(
      compiledAssetOutputPath(join(card, 'sample.js'), 'js', structure, env),
    ).toBe('storybook/components/card/sample');
    expect(
      compiledAssetOutputPath(join(demo, 'demo.js'), 'js', structure, env),
    ).toBe('js/demo/demo');
    expect(
      isMirroredComponentPath('components/demo/demo.twig', structure),
    ).toBe(false);
  });

  it('rejects two declared Drupal SDC sources targeting the same directory', () => {
    const env = makeEnv();
    const sources = ['components', 'layout'].map((name) => ({
      name,
      directory: join(env.srcDir, name),
    }));
    const cards = sources.map(({ directory }) => join(directory, 'card'));
    for (const card of cards) {
      mkdirSync(card, { recursive: true });
      writeFileSync(join(card, 'card.component.yml'), 'name: Card');
    }

    expect(() =>
      resolveProjectStructure({
        ...env,
        SDC: true,
        platformAdapter: getPlatformAdapter('drupal'),
        structureImplementations: sources,
      }),
    ).toThrow(
      `Multiple Drupal SDC sources would write ./components/card: ${cards[0]} and ${cards[1]}.`,
    );
  });

  it('keeps distinct nested SDC paths and ignores Storybook-only markers', () => {
    const env = makeEnv();
    const components = join(env.srcDir, 'components');
    const gallery = join(env.srcDir, 'gallery');
    const card = join(components, 'card');
    const nested = join(card, 'card');
    for (const dir of [card, nested, join(gallery, 'card')]) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'card.component.yml'), 'name: Card');
    }
    const structure = resolveProjectStructure({
      ...env,
      SDC: true,
      platformAdapter: getPlatformAdapter('drupal'),
      structureImplementations: [
        { name: 'components', directory: components },
        {
          name: 'gallery',
          directory: gallery,
          storybook: ['card/*.component.yml'],
        },
      ],
    });

    expect(structure.sdcDirectories).toEqual([
      { directory: nested, output: 'components/card/card' },
      { directory: card, output: 'components/card' },
    ]);
  });

  it('routes component YAML, Twig, CSS and JavaScript together across declared roots', () => {
    const env = makeEnv();
    const components = join(env.srcDir, 'components');
    const layout = join(env.srcDir, 'layout');
    const card = join(components, 'card');
    const banner = join(layout, 'banner');
    for (const directory of [card, banner]) {
      mkdirSync(directory, { recursive: true });
      writeFileSync(
        join(directory, 'component.component.yml'),
        'name: Component',
      );
    }
    env.structureImplementations = [
      { name: 'components', directory: components },
      { name: 'layout', directory: layout },
    ];
    env.SDC = true;
    env.platformAdapter = getPlatformAdapter('drupal');

    const structure = resolveProjectStructure(env);
    expect(
      compiledAssetOutputPath(join(card, 'card.scss'), 'css', structure, env),
    ).toBe('components/card/card__style');
    expect(
      compiledAssetOutputPath(join(banner, 'banner.js'), 'js', structure, env),
    ).toBe('components/banner/banner');
    expect(
      copiedComponentOutputPath(join(banner, '_partial.twig'), structure),
    ).toBe('components/banner/_partial.twig');
    expect(
      copiedComponentOutputPath(join(layout, 'grid/grid.twig'), structure),
    ).toBe('layout/grid/grid.twig');
    expect(
      isMirroredComponentPath('components/mixins/config.json', structure),
    ).toBe(false);
    expect(
      isMirroredComponentPath('components/banner/banner.js.map', structure),
    ).toBe(true);

    for (const options of [
      { SDC: false },
      { platformAdapter: getPlatformAdapter('none') },
      { platformAdapter: getPlatformAdapter('wordpress') },
    ]) {
      const splitEnv = { ...env, ...options };
      const split = resolveProjectStructure(splitEnv);
      expect(split.mirrorComponentOutput).toBe(false);
      expect(
        compiledAssetOutputPath(
          join(card, 'card.scss'),
          'css',
          split,
          splitEnv,
        ),
      ).toBe('css/card/card');
    }
  });

  it.each(['.', 'components', 'components/nested'])(
    'keeps the whole build split if ./components overlaps %s',
    (directory) => {
      const env = makeEnv();
      const overlappingRoot = join(env.projectDir, directory);
      env.structureImplementations = [
        { name: 'components', directory: join(env.srcDir, 'components') },
        { name: 'overlap', directory: overlappingRoot },
      ];
      env.SDC = true;
      env.platformAdapter = getPlatformAdapter('drupal');
      const structure = resolveProjectStructure(env);
      expect(structure.overlappingComponentRoot).toBe(overlappingRoot);
      expect(structure.mirrorComponentOutput).toBe(false);
      expect(structure.sdcDirectories).toBeUndefined();
    },
  );

  it('preserves authored JavaScript and warns once when the component source is the mirror location', () => {
    const env = makeEnv();
    const card = join(env.projectDir, 'components/card');
    const second = join(env.srcDir, 'components/banner');
    const source = 'window.sdcSource = true;\n';
    for (const [dir, name] of [
      [card, 'card'],
      [second, 'banner'],
    ]) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${name}.component.yml`), `name: ${name}\n`);
      writeFileSync(join(dir, `${name}.js`), source);
    }
    writeFileSync(
      join(env.projectDir, 'project.emulsify.json'),
      JSON.stringify({
        project: { platform: 'drupal', singleDirectoryComponents: true },
        variant: {
          structureImplementations: [
            { name: 'components', directory: './components' },
            { name: 'extra', directory: './src/components' },
          ],
        },
      }),
    );

    const root = process.cwd();
    const build = spawnSync(
      process.execPath,
      [
        join(root, 'node_modules/vite/bin/vite.js'),
        'build',
        '--config',
        join(root, 'config/vite/vite.config.js'),
      ],
      {
        cwd: env.projectDir,
        encoding: 'utf8',
        env: { ...process.env, CI: '1', FORCE_COLOR: '0' },
      },
    );
    if (build.status !== 0)
      throw new Error(build.error?.message || build.stderr);

    expect(readFileSync(join(card, 'card.js'))).toEqual(Buffer.from(source));
    expect(
      readFileSync(join(env.projectDir, 'dist/js/card/card.js'), 'utf8'),
    ).toContain('window.sdcSource');
    expect(
      readFileSync(join(env.projectDir, 'dist/extra/banner/banner.js'), 'utf8'),
    ).toContain('window.sdcSource');
    expect(build.stderr.match(/Keeping split output/g)).toHaveLength(1);
    expect(build.stderr).toContain('Source root "./components"');
    expect(build.stderr).toContain('for example in src/components');
  });
});
