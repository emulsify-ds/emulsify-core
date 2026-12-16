/** @file Additive Drupal SDC output ownership and source protection. */

import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { getPlatformAdapter } from '../../platforms.js';
import { resolveProjectStructure } from '../../project-structure.js';
import { createSourceFileIndex } from './source-file-index.js';
import { copyStructuredSdcComponents } from './structured-sdc-copies.js';

let project;

function write(path, content) {
  const absolute = join(project, path);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
  return absolute;
}

function makeBuild(src = 'src/components', { watch = false } = {}) {
  const structure = resolveProjectStructure({
    projectDir: project,
    srcDir: join(project, 'src'),
    srcExists: true,
    SDC: true,
    platformAdapter: getPlatformAdapter('drupal'),
    structureImplementations: [
      { name: 'components', directory: join(project, src) },
    ],
  });
  const plugin = copyStructuredSdcComponents({
    projectDir: project,
    structure,
    sourceFileIndex: createSourceFileIndex(structure),
  });
  const context = { warn: jest.fn() };
  plugin.configResolved({ root: project, build: { watch } });
  return {
    context,
    plugin,
    build(bundle = {}) {
      plugin.buildStart.call(context);
      plugin.generateBundle.call(context, {}, bundle);
      plugin.writeBundle.handler.call(context);
    },
  };
}

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'emulsify-additive-sdc-'));
});

afterEach(() => {
  rmSync(project, { recursive: true, force: true });
});

it('warns once and leaves authored files intact when ./components is a source root', () => {
  const authored = Buffer.from('// Preserve these exact bytes\r\n');
  const source = write('components/card/card.js', authored);
  write('components/card/card.component.yml', 'name: Card');
  const split = write('dist/js/card/card.js', 'console.log("built");');
  const { build, context } = makeBuild('components');
  build({
    'js/card/card.js': {
      type: 'chunk',
      isEntry: true,
      facadeModuleId: source,
      fileName: 'js/card/card.js',
    },
  });
  expect(readFileSync(source)).toEqual(authored);
  expect(readFileSync(split, 'utf8')).toBe('console.log("built");');
  expect(context.warn).toHaveBeenCalledTimes(1);
  expect(context.warn).toHaveBeenCalledWith(
    expect.stringMatching(
      /Source root "\.\/components".*Complete Drupal SDC directories need component sources outside \.\/components, for example in src\/components/,
    ),
  );
});

it('stops before touching a ./components symlink to the split output', () => {
  const split = write('dist/components/card/card.twig', '<h2>Card</h2>');
  symlinkSync(
    join(project, 'dist/components'),
    join(project, 'components'),
    'junction',
  );
  const { build } = makeBuild();
  expect(() => build()).toThrow(
    /Replace the \.\/components symlink before building/,
  );
  expect(lstatSync(join(project, 'components')).isSymbolicLink()).toBe(true);
  expect(readFileSync(split, 'utf8')).toBe('<h2>Card</h2>');
});

it('preserves an unmanaged file and skips paths through nested symlinks', () => {
  write('src/components/card/card.component.yml', 'name: Card');
  write('src/components/card/card.twig', '<h2>Source</h2>');
  const manual = write('components/card/card.twig', '<h2>Manual</h2>');
  write('src/components/linked/linked.component.yml', 'name: Linked');
  const linked = write('src/linked/linked.component.yml', 'name: Source');
  symlinkSync(
    join(project, 'src/linked'),
    join(project, 'components/linked'),
    'junction',
  );
  const { build, context } = makeBuild();
  build();
  expect(readFileSync(manual, 'utf8')).toBe('<h2>Manual</h2>');
  expect(readFileSync(linked, 'utf8')).toBe('name: Source');
  expect(context.warn).toHaveBeenCalledTimes(2);
});

it('keeps unmanaged and edited files while removing stale output on a fresh build', () => {
  const marker = write('src/components/card/card.component.yml', 'name: Card');
  write('src/components/card/card.twig', '<h2>Source</h2>');
  const manual = write('components/card/manual.txt', 'owner');
  const split = write('dist/components/card/card.component.yml', 'name: Card');
  makeBuild().build();

  const copied = write('components/card/card.twig', '<h2>Edited</h2>');
  unlinkSync(marker);
  makeBuild().build();

  expect(existsSync(join(project, 'components/card/card.component.yml'))).toBe(
    false,
  );
  expect(readFileSync(split, 'utf8')).toBe('name: Card');
  expect(readFileSync(copied, 'utf8')).toBe('<h2>Edited</h2>');
  expect(readFileSync(manual, 'utf8')).toBe('owner');
});

it('prunes managed paths after a watched source or its component marker is deleted', () => {
  const marker = write('src/components/card/card.component.yml', 'name: Card');
  const asset = write('src/components/card/card.asset.txt', 'asset');
  const js = write('src/components/card/card.js', 'export const n = 1;');
  const split = write(
    'dist/js/card/card.js',
    'const n = 1;\n//# sourceMappingURL=card.js.map\n',
  );
  write('dist/js/card/card.js.map', '{}');
  const { build, plugin, context } = makeBuild('src/components', {
    watch: true,
  });
  build({
    'js/card/card.js': {
      type: 'chunk',
      isEntry: true,
      facadeModuleId: js,
      fileName: 'js/card/card.js',
    },
  });

  expect(
    readFileSync(join(project, 'components/card/card.js'), 'utf8'),
  ).not.toContain('sourceMappingURL');
  expect(existsSync(join(project, 'components/card/card.js.map'))).toBe(false);

  unlinkSync(asset);
  plugin.watchChange.call(context, asset, { event: 'delete' });
  expect(existsSync(join(project, 'components/card/card.asset.txt'))).toBe(
    false,
  );

  unlinkSync(marker);
  plugin.watchChange.call(context, marker, { event: 'delete' });
  expect(existsSync(join(project, 'components/card'))).toBe(false);
  expect(readFileSync(split, 'utf8')).toContain('sourceMappingURL=card.js.map');
});
