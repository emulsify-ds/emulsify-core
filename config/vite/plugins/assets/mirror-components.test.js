/**
 * @file Tests for Drupal component mirror plugin behavior.
 */

import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'fs';
import { dirname, join, resolve } from 'path';

import { mirrorComponentsToRoot } from './mirror-components.js';
import { makeTempProject } from '../../test-utils/plugins.js';

const MIRROR_STATE_FILE = '.emulsify-mirror-state.json';

const readMirrorState = (outDir) =>
  JSON.parse(readFileSync(join(outDir, MIRROR_STATE_FILE), 'utf8'));

describe('component mirror plugin', () => {
  let projectDir;

  afterEach(() => {
    if (projectDir) {
      rmSync(projectDir, { recursive: true, force: true });
    }
    jest.restoreAllMocks();
  });

  it('mirrors built components when enabled and skips mirroring when disabled', () => {
    projectDir = makeTempProject();
    const outDir = join(projectDir, 'dist');
    const distComponentFile = join(outDir, 'components/card/card.twig');
    const rootComponentFile = join(projectDir, 'components/card/card.twig');
    const disabledMirror = mirrorComponentsToRoot({
      enabled: false,
      projectDir,
    });
    const enabledMirror = mirrorComponentsToRoot({
      enabled: true,
      projectDir,
    });

    mkdirSync(join(outDir, 'components/card'), { recursive: true });
    writeFileSync(distComponentFile, '<article>{{ title }}</article>');
    disabledMirror.configResolved({ build: { outDir } });
    expect(disabledMirror.writeBundle()).toBeUndefined();
    expect(existsSync(distComponentFile)).toBe(true);
    expect(existsSync(rootComponentFile)).toBe(false);

    enabledMirror.configResolved({ build: { outDir } });
    expect(enabledMirror.writeBundle()).toBeUndefined();
    expect(existsSync(distComponentFile)).toBe(false);
    expect(existsSync(join(outDir, 'components'))).toBe(false);
    expect(existsSync(rootComponentFile)).toBe(true);
    expect(readMirrorState(outDir).completedAt).toEqual(expect.any(String));
  });

  it('rejects a symlink to staging before Vite cleans the output directory', () => {
    projectDir = makeTempProject();
    const outDir = join(projectDir, 'dist');
    const staging = join(outDir, 'components');
    const destination = join(projectDir, 'components');
    const file = join(staging, 'card/card.twig');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, '<article>Card</article>');
    symlinkSync(staging, destination, 'junction');

    const mirror = mirrorComponentsToRoot({ enabled: true, projectDir });
    mirror.configResolved({ build: { outDir } });
    expect(() => mirror.buildStart()).toThrow(
      /Replace the \.\/components symlink before building/,
    );
    expect(lstatSync(destination).isSymbolicLink()).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe('<article>Card</article>');
  });

  it('rechecks the mirror root before writing a watch build', () => {
    projectDir = makeTempProject();
    const outDir = join(projectDir, 'dist');
    const target = join(projectDir, 'shared');
    const mirror = mirrorComponentsToRoot({ enabled: true, projectDir });
    mirror.configResolved({ build: { outDir, watch: {} } });
    mirror.buildStart();

    mkdirSync(join(outDir, 'components'), { recursive: true });
    writeFileSync(join(outDir, 'components/card.twig'), 'built');
    mkdirSync(target);
    writeFileSync(join(target, 'card.twig'), 'authored');
    symlinkSync(target, join(projectDir, 'components'), 'junction');
    expect(() => mirror.writeBundle()).toThrow(/\.\/components symlink/);
    expect(readFileSync(join(target, 'card.twig'), 'utf8')).toBe('authored');
    expect(existsSync(join(outDir, 'components/card.twig'))).toBe(true);
  });

  it('allows symlinked sources in split and Storybook builds', () => {
    projectDir = makeTempProject();
    const target = join(projectDir, 'src');
    mkdirSync(target);
    symlinkSync(target, join(projectDir, 'components'), 'junction');
    const warn = jest.fn();
    const split = mirrorComponentsToRoot({ enabled: false, projectDir });
    const overlap = mirrorComponentsToRoot({
      enabled: false,
      projectDir,
      overlappingSourceRoot: target,
    });
    const storybook = mirrorComponentsToRoot({ enabled: true, projectDir });
    storybook.configResolved({ build: { assetsDir: 'storybook-assets' } });
    for (const plugin of [split, overlap, storybook]) {
      plugin.buildStart.call({ warn });
      plugin.writeBundle();
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Keeping split output'),
    );
  });

  it('keeps files outside SDC directories and warns once per build, including watch rebuilds', () => {
    projectDir = makeTempProject();
    const outDir = join(projectDir, 'dist');
    const mirror = mirrorComponentsToRoot({
      enabled: true,
      projectDir,
      isMirrored: (file) => file.startsWith('components/card/'),
    });
    const warn = jest.fn();
    const files = ['catalog.json', 'docs/index.twig'];
    for (const file of [...files, 'card/card.twig']) {
      const path = join(outDir, 'components', file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, file);
    }

    mirror.configResolved({ build: { outDir } });
    mirror.writeBundle.call({ warn });
    expect(warn).toHaveBeenCalledTimes(1);
    const [message] = warn.mock.calls[0];
    expect(message).toContain('dist/components');
    expect(message).toContain('storybook');
    expect(message).not.toContain('card.twig');
    for (const file of files) {
      expect(message).toContain(file);
      expect(readFileSync(join(outDir, 'components', file), 'utf8')).toBe(file);
      expect(existsSync(join(projectDir, 'components', file))).toBe(false);
    }
    expect(existsSync(join(outDir, 'components/card'))).toBe(false);
    expect(existsSync(join(projectDir, 'components/card/card.twig'))).toBe(
      true,
    );

    mirror.configResolved({ build: { outDir, watch: {} } });
    mirror.writeBundle.call({ warn });
    mirror.writeBundle.call({ warn });
    expect(warn.mock.calls).toEqual([[message], [message], [message]]);
  });

  it('does not rewrite identical mirrored component files', () => {
    projectDir = makeTempProject();
    const outDir = join(projectDir, 'dist');
    const distComponentFile = join(outDir, 'components/card/card.twig');
    const rootComponentFile = join(projectDir, 'components/card/card.twig');
    const mirror = mirrorComponentsToRoot({ enabled: true, projectDir });

    mkdirSync(join(outDir, 'components/card'), { recursive: true });
    mkdirSync(join(projectDir, 'components/card'), { recursive: true });
    writeFileSync(distComponentFile, '<article>{{ title }}</article>');
    writeFileSync(rootComponentFile, '<article>{{ title }}</article>');
    utimesSync(
      rootComponentFile,
      new Date('2000-01-01T00:00:00Z'),
      new Date('2000-01-01T00:00:00Z'),
    );
    const rootMtimeBefore = statSync(rootComponentFile).mtimeMs;

    mirror.configResolved({ build: { outDir } });
    expect(mirror.writeBundle()).toBeUndefined();

    expect(existsSync(distComponentFile)).toBe(false);
    expect(statSync(rootComponentFile).mtimeMs).toBe(rootMtimeBefore);
  });

  it('replaces an identical destination symlink without touching its target', () => {
    projectDir = makeTempProject();
    const outDir = join(projectDir, 'dist');
    const distComponentFile = join(outDir, 'components/card/card.twig');
    const rootComponentFile = join(projectDir, 'components/card/card.twig');
    const sharedFile = join(projectDir, 'shared/card.twig');
    const contents = '<article>{{ title }}</article>';
    const mirror = mirrorComponentsToRoot({ enabled: true, projectDir });

    mkdirSync(join(distComponentFile, '..'), { recursive: true });
    mkdirSync(join(rootComponentFile, '..'), { recursive: true });
    mkdirSync(join(sharedFile, '..'), { recursive: true });
    writeFileSync(distComponentFile, contents);
    writeFileSync(sharedFile, contents);
    utimesSync(
      sharedFile,
      new Date('2000-01-01T00:00:00Z'),
      new Date('2000-01-01T00:00:00Z'),
    );
    const sharedMtimeBefore = statSync(sharedFile).mtimeMs;
    symlinkSync(sharedFile, rootComponentFile);

    mirror.configResolved({ build: { outDir } });
    expect(mirror.writeBundle()).toBeUndefined();

    expect(existsSync(distComponentFile)).toBe(false);
    expect(lstatSync(rootComponentFile).isSymbolicLink()).toBe(false);
    expect(readFileSync(rootComponentFile, 'utf8')).toBe(contents);
    expect(readFileSync(sharedFile, 'utf8')).toBe(contents);
    expect(statSync(sharedFile).mtimeMs).toBe(sharedMtimeBefore);
  });

  it('keeps interleaved build observations free of partial dist component files', () => {
    projectDir = makeTempProject();
    const outDir = join(projectDir, 'dist');
    const fixtureFiles = [
      'card.js',
      'card.css',
      'card.twig',
      'card.component.yml',
      'card.asset.txt',
    ];
    const firstMirror = mirrorComponentsToRoot({ enabled: true, projectDir });
    const secondMirror = mirrorComponentsToRoot({ enabled: true, projectDir });
    const writeDistFixture = (label) => {
      mkdirSync(join(outDir, 'components/card'), { recursive: true });
      for (const fileName of fixtureFiles) {
        writeFileSync(
          join(outDir, 'components/card', fileName),
          `${fileName}: ${label}`,
        );
      }
    };
    const expectMirroredFixture = (label) => {
      for (const fileName of fixtureFiles) {
        expect(existsSync(join(outDir, 'components/card', fileName))).toBe(
          false,
        );
        expect(
          readFileSync(join(projectDir, 'components/card', fileName), 'utf8'),
        ).toBe(`${fileName}: ${label}`);
      }
    };

    firstMirror.configResolved({ build: { outDir } });
    secondMirror.configResolved({ build: { outDir } });

    writeDistFixture('first build');
    expect(firstMirror.writeBundle()).toBeUndefined();
    expectMirroredFixture('first build');

    writeDistFixture('second build');
    expect(secondMirror.writeBundle()).toBeUndefined();
    expectMirroredFixture('second build');
    expect(readMirrorState(outDir).completedAt).toEqual(expect.any(String));
  });

  it('rebases source paths when development maps move out of dist', () => {
    projectDir = makeTempProject();
    const outDir = join(projectDir, 'dist');
    const distComponentDir = join(outDir, 'components/card');
    const rootComponentDir = join(projectDir, 'components/card');
    const sourceDir = join(projectDir, 'src/components/card');
    const sourceFiles = {
      js: join(sourceDir, 'card.js'),
      scss: join(sourceDir, 'card.scss'),
      partial: join(projectDir, 'src/components/shared/_tokens.scss'),
    };
    const distMaps = {
      js: join(distComponentDir, 'card.js.map'),
      css: join(distComponentDir, 'card.css.map'),
    };
    const rootMaps = {
      js: join(rootComponentDir, 'card.js.map'),
      css: join(rootComponentDir, 'card.css.map'),
    };
    const mirror = mirrorComponentsToRoot({ enabled: true, projectDir });

    mkdirSync(distComponentDir, { recursive: true });
    mkdirSync(sourceDir, { recursive: true });
    mkdirSync(join(sourceFiles.partial, '..'), { recursive: true });
    writeFileSync(sourceFiles.js, 'export const card = true;\n');
    writeFileSync(sourceFiles.scss, '.card { color: $ink; }\n');
    writeFileSync(sourceFiles.partial, '$ink: rebeccapurple;\n');
    writeFileSync(
      distMaps.js,
      JSON.stringify({
        version: 3,
        sources: ['../../../src/components/card/card.js'],
        sourcesContent: ['export const card = true;\n'],
        names: [],
        mappings: 'AAAA',
      }),
    );
    writeFileSync(
      distMaps.css,
      JSON.stringify({
        version: 3,
        sources: [
          '../../../src/components/card/card.scss',
          '../../../src/components/shared/_tokens.scss',
        ],
        sourcesContent: ['.card { color: $ink; }\n', '$ink: rebeccapurple;\n'],
        names: [],
        mappings: 'AAAA;ACAA',
      }),
    );

    mirror.configResolved({ build: { outDir, watch: {} } });
    expect(mirror.writeBundle()).toBeUndefined();

    expect(existsSync(distMaps.js)).toBe(false);
    expect(existsSync(distMaps.css)).toBe(false);
    const jsMap = JSON.parse(readFileSync(rootMaps.js, 'utf8'));
    const cssMap = JSON.parse(readFileSync(rootMaps.css, 'utf8'));
    expect(jsMap.sources).toEqual(['../../src/components/card/card.js']);
    expect(cssMap.sources).toEqual([
      '../../src/components/card/card.scss',
      '../../src/components/shared/_tokens.scss',
    ]);
    expect(resolve(dirname(rootMaps.js), jsMap.sources[0])).toBe(
      sourceFiles.js,
    );
    expect(
      cssMap.sources.map((source) => resolve(dirname(rootMaps.css), source)),
    ).toEqual([sourceFiles.scss, sourceFiles.partial]);
    expect(cssMap.sourcesContent).toEqual([
      '.card { color: $ink; }\n',
      '$ink: rebeccapurple;\n',
    ]);
  });

  it('keeps watch maps but removes stale mirrored maps for production', () => {
    projectDir = makeTempProject();
    const outDir = join(projectDir, 'dist');
    const rootComponentDir = join(projectDir, 'components/card');
    const sourceMap = join(rootComponentDir, 'card.js.map');
    const upperCaseSourceMap = join(rootComponentDir, 'card.css.MAP');
    const componentFile = join(rootComponentDir, 'card.js');
    const mapAsset = join(rootComponentDir, 'regions.map');
    const watchMirror = mirrorComponentsToRoot({ enabled: true, projectDir });
    const productionMirror = mirrorComponentsToRoot({
      enabled: true,
      projectDir,
    });

    mkdirSync(rootComponentDir, { recursive: true });
    writeFileSync(sourceMap, '{}');
    writeFileSync(upperCaseSourceMap, '{}');
    writeFileSync(componentFile, 'export default {};');
    writeFileSync(mapAsset, 'legitimate map asset');

    watchMirror.configResolved({ build: { outDir, watch: {} } });
    expect(watchMirror.writeBundle()).toBeUndefined();
    expect(existsSync(sourceMap)).toBe(true);
    expect(existsSync(upperCaseSourceMap)).toBe(true);

    productionMirror.configResolved({ build: { outDir } });
    expect(productionMirror.writeBundle()).toBeUndefined();
    expect(existsSync(sourceMap)).toBe(false);
    expect(existsSync(upperCaseSourceMap)).toBe(false);
    expect(readFileSync(componentFile, 'utf8')).toBe('export default {};');
    expect(readFileSync(mapAsset, 'utf8')).toBe('legitimate map asset');
  });

  it('warns when a previous mirror build marker was interrupted', () => {
    projectDir = makeTempProject();
    const outDir = join(projectDir, 'dist');
    const markerFile = join(outDir, MIRROR_STATE_FILE);
    const mirror = mirrorComponentsToRoot({ enabled: true, projectDir });
    const consoleWarn = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => {});

    mkdirSync(outDir, { recursive: true });
    writeFileSync(
      markerFile,
      JSON.stringify({
        startedAt: '2026-05-26T00:00:00.000Z',
        completedAt: null,
        version: '0.0.0-test',
      }),
    );

    mirror.configResolved({ build: { outDir } });
    expect(mirror.writeBundle()).toBeUndefined();

    expect(consoleWarn).toHaveBeenCalledWith(
      expect.stringContaining(
        'Previous Emulsify component mirror build was interrupted',
      ),
    );
    expect(readMirrorState(outDir).completedAt).toEqual(expect.any(String));
    consoleWarn.mockRestore();
  });
});
