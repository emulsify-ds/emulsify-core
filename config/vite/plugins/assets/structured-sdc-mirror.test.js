/**
 * @file Protect declared Drupal SDC output across upgrades and watch cycles.
 */
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { makeEnv, makeTempProject } from '../../test-utils/plugins.js';
import { makePlugins } from '../index.js';

jest.mock('../twig/vituum-patch.js', () => ({ makeTwigPlugins: () => [] }));

let projectDir;
const output = 'components/card/';
const source = 'src/components/card/';
const record = 'components/.emulsify-sdc-copies.json';
const read = (path) => readFileSync(join(projectDir, path), 'utf8');

function write(path, contents) {
  const file = join(projectDir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents);
  return file;
}

function setup(watch = false) {
  const plugins = makePlugins(
    makeEnv(projectDir, {
      platform: 'drupal',
      SDC: true,
      structureImplementations: [
        { name: 'components', directory: join(projectDir, 'src/components') },
        { name: 'layout', directory: join(projectDir, 'src/layout') },
      ],
    }),
  ).flat(Infinity);
  const config = {
    root: projectDir,
    build: { outDir: join(projectDir, 'dist'), watch },
  };
  const context = {
    warn: jest.fn(),
    environment: { config },
    addWatchFile: jest.fn(),
  };
  const writers = [
    'stable-watch-output',
    'copy-twig-files',
    'copy-all-src-assets',
    'mirror-components-to-root',
  ].map((name) =>
    plugins.find((plugin) => plugin?.name === 'emulsify-' + name),
  );
  for (const plugin of writers) plugin.configResolved(config);
  return {
    warn: context.warn,
    build(css) {
      for (const plugin of writers) plugin.buildStart.call(context);
      const file = output + 'card.css';
      const bundle = css ? { [file]: { type: 'asset', source: css } } : {};
      writers[0].generateBundle({}, bundle);
      if (bundle[file]) write('dist/' + file, css);
      for (const plugin of writers) {
        const hook = plugin.writeBundle;
        (hook.handler || hook).call(context, {}, bundle);
      }
    },
    remove(path) {
      const id = join(projectDir, path);
      unlinkSync(id);
      for (const plugin of writers)
        plugin.watchChange?.call(context, id, { event: 'delete' });
    },
  };
}

beforeEach(() => {
  projectDir = makeTempProject();
  write(source + 'card.component.yml', 'name: Card');
});

afterEach(() => rmSync(projectDir, { recursive: true, force: true }));

it('updates 4.6.1 output and prunes only unmodified owned files on a fresh build', () => {
  const hash = createHash('sha256').update('old').digest('hex');
  write(
    record,
    JSON.stringify({
      version: 1,
      files: { 'card/card.twig': [hash], 'card/gone.txt': [hash] },
    }),
  );
  write(output + 'card.twig', 'old');
  write(output + 'gone.txt', 'old');
  write(output + 'manual.txt', 'manual');
  write(source + 'card.twig', 'new');
  setup().build();
  expect(read(output + 'card.twig')).toBe('new');
  expect(existsSync(join(projectDir, output, 'gone.txt'))).toBe(false);
  write(output + 'card.twig', 'edited');
  rmSync(join(projectDir, source), { recursive: true });
  setup().build();
  expect(read(output + 'card.twig')).toBe('edited');
  expect(read(output + 'manual.txt')).toBe('manual');
  expect(existsSync(join(projectDir, output, 'card.component.yml'))).toBe(
    false,
  );
});

it('protects manual files and nested symlinks even during watch comparisons', () => {
  write(source + 'card.twig', 'new');
  write(source + 'media/image.svg', 'built');
  write(output + 'card.twig', 'manual');
  const target = write('outside/image.svg', 'authored');
  symlinkSync(dirname(target), join(projectDir, output, 'media'), 'junction');
  const { build, warn } = setup(true);
  build();
  expect(read(output + 'card.twig')).toBe('manual');
  expect(read('outside/image.svg')).toBe('authored');
  expect(warn).toHaveBeenCalledTimes(2);
  expect(existsSync(join(projectDir, 'dist/components'))).toBe(false);
});

it('retains skipped outputs and prunes watched sources even before another successful build', () => {
  write(source + 'image.svg', 'icon');
  write(source + 'card.scss', '.card {}');
  const { build, remove, warn } = setup(true);
  build('.card {}');
  build('.card {}');
  expect(read(output + 'card.css')).toBe('.card {}');
  expect(read(output + 'image.svg')).toBe('icon');
  expect(read(output + 'card.component.yml')).toBe('name: Card');
  remove(source + 'card.scss');
  expect(existsSync(join(projectDir, output, 'card.css'))).toBe(false);
  remove(source + 'image.svg');
  expect(existsSync(join(projectDir, output, 'image.svg'))).toBe(false);
  remove(source + 'card.component.yml');
  expect(existsSync(join(projectDir, output))).toBe(false);
  expect(warn).not.toHaveBeenCalled();
});

it('leaves edits in place on rebuild and refuses paths outside the ownership record', () => {
  write(source + 'card.twig', 'original');
  const { build, warn } = setup(true);
  build();
  write(output + 'card.twig', 'edited');
  write(source + 'card.twig', 'replacement');
  build();
  expect(read(output + 'card.twig')).toBe('edited');
  expect(warn).toHaveBeenCalledWith(
    expect.stringContaining('./components/card/card.twig'),
  );
  write(
    record,
    JSON.stringify({ version: 1, files: { '../unrelated': ['a'.repeat(64)] } }),
  );
  expect(build).toThrow(/Invalid Drupal SDC output path/);
});

it('keeps edited watch maps and removes only stale generated maps once ownership is recorded', () => {
  write('dist/' + output + 'card.css.map', '{"version":3}');
  write('dist/' + output + 'card.js.map', '{"version":3}');
  setup(true).build();
  write(output + 'card.css.map', 'edited');
  setup().build();
  expect(read(output + 'card.css.map')).toBe('edited');
  expect(existsSync(join(projectDir, output, 'card.js.map'))).toBe(false);
});

it('only cleans legacy maps beside owned outputs on the first production build', () => {
  write(output + 'card.css.map', '{"version":3}');
  write(output + 'vendor.js.map', 'unrelated');
  write(output + 'local.js', 'manual script');
  write(output + 'local.js.map', 'manual map');
  write('dist/' + output + 'local.js', 'compiled script');
  setup().build('.card {}');
  expect(existsSync(join(projectDir, output, 'card.css.map'))).toBe(false);
  expect(read(output + 'vendor.js.map')).toBe('unrelated');
  expect(read(output + 'local.js.map')).toBe('manual map');
});

it('keeps Markdown documentation out of declared Drupal component directories as in 4.6.1', () => {
  write(source + 'README.md', 'author notes');
  write(source + 'usage.markdown', 'usage');
  write('src/components/elsewhere/README.md', 'outside the mirror');
  setup().build();
  expect(existsSync(join(projectDir, output, 'README.md'))).toBe(false);
  expect(existsSync(join(projectDir, output, 'usage.markdown'))).toBe(false);
  expect(read('dist/components/elsewhere/README.md')).toBe(
    'outside the mirror',
  );
});

it('does not prune a different root’s mirrored script on deletion of a split entry', () => {
  unlinkSync(join(projectDir, source, 'card.component.yml'));
  write(source + 'card.js', 'split source');
  write('src/layout/card/card.component.yml', 'name: Card');
  write('src/layout/card/card.js', 'mirrored source');
  write('dist/' + output + 'card.js', 'from layout');
  const { build, remove } = setup(true);
  build();
  remove(source + 'card.js');
  expect(read(output + 'card.js')).toBe('from layout');
  remove('src/layout/card/card.js');
  expect(existsSync(join(projectDir, output, 'card.js'))).toBe(false);
});
