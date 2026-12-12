/**
 * @file Active skin selection and Sass slot integration.
 */

import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { compile } from 'sass';

import { resetProjectConfigCache } from './project-config.js';
import { createSkinImporter, listSkins, resolveActiveSkin } from './skins.js';

const fileHref = (file) => pathToFileURL(realpathSync(file)).href;
const hrefs = (result) => result.loadedUrls.map((url) => url.href);

describe('project skins', () => {
  let project;
  let originalSkin;
  let directory;

  function write(relativePath, contents) {
    const file = join(project, relativePath);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents);
    return file;
  }

  function install(name, metadata) {
    return write(
      join(directory, name, 'skin.json'),
      JSON.stringify({ name, ...metadata }),
    );
  }

  function compileSlot(slot = 'components/card/card-skin', skin) {
    const entry = write(
      'src/components/card/card.scss',
      '@forward "emulsify-skin:' + slot + '";\n.card { display: grid; }\n',
    );
    return compile(entry, {
      importers: [createSkinImporter({ projectDir: project, skin })],
    });
  }

  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), 'emulsify-skins-'));
    directory = 'src/skins';
    mkdirSync(join(project, directory), { recursive: true });
    originalSkin = process.env.EMULSIFY_SKIN;
    delete process.env.EMULSIFY_SKIN;
  });

  afterEach(() => {
    if (originalSkin === undefined) delete process.env.EMULSIFY_SKIN;
    else process.env.EMULSIFY_SKIN = originalSkin;
    resetProjectConfigCache();
    rmSync(project, { recursive: true, force: true });
  });

  it('selects the env, project, manifest, and only-skin settings in order', () => {
    expect(resolveActiveSkin(project)).toEqual({
      name: 'none',
      source: 'none',
    });
    install('classic', { label: 'Classic' });
    expect(resolveActiveSkin(project)).toEqual({
      name: 'classic',
      source: 'only-installed',
    });

    install('night', { label: 'After dark', extends: 'classic' });
    expect(resolveActiveSkin(project)).toEqual({
      name: 'none',
      source: 'none',
    });
    write('src/skins/skins.json', '{"default":"classic"}');
    expect(resolveActiveSkin(project)).toEqual({
      name: 'classic',
      source: 'skins.json',
    });

    write('project.emulsify.json', '{"system":{"skin":"night"}}');
    resetProjectConfigCache();
    expect(resolveActiveSkin(project)).toEqual({
      name: 'night',
      source: 'system.skin',
    });

    process.env.EMULSIFY_SKIN = 'none';
    expect(resolveActiveSkin(project)).toEqual({
      name: 'none',
      source: 'EMULSIFY_SKIN',
    });
  });

  it('reads and sorts root-level packages when the project has no src directory', () => {
    rmSync(join(project, 'src'), { recursive: true });
    directory = 'skins';
    install('classic', { label: 'Classic', assets: ['ignored'] });
    install('night', { label: 'After dark', extends: 'classic' });
    install('invalid', { name: 'different' });
    write('skins/notes/readme.md', 'Not a package.');

    expect(listSkins(project)).toEqual([
      { name: 'night', label: 'After dark', extends: 'classic' },
      { name: 'classic', label: 'Classic' },
    ]);
  });

  it('loads the closest module, falls back through parents and tracks real paths', () => {
    install('classic');
    install('night', { extends: 'classic' });
    install('high-contrast', { extends: 'night' });
    const classic = write(
      'src/skins/classic/components/card/_card-skin.scss',
      '.classic { color: red; }',
    );
    const night = write(
      'src/skins/night/components/card/card-skin/_index.scss',
      '@use "../../../base/tokens";\n.night { color: tokens.$text; }',
    );
    const tokens = write('src/skins/night/base/_tokens.scss', '$text: blue;');
    const badge = write(
      'src/skins/classic/components/card/_badge-skin.scss',
      '.badge { color: purple; }',
    );

    const original = compileSlot(undefined, 'classic');
    expect(original.css).toContain('color: red');
    expect(hrefs(original)).toContain(fileHref(classic));

    const inheriting = compileSlot(undefined, 'high-contrast');
    expect(inheriting.css).toContain('color: blue');
    expect(inheriting.css).not.toContain('color: red');
    expect(hrefs(inheriting)).toEqual(
      expect.arrayContaining([fileHref(night), fileHref(tokens)]),
    );

    const fallback = compileSlot(
      'components/card/badge-skin.scss',
      'high-contrast',
    );
    expect(fallback.css).toContain('color: purple');
    expect(hrefs(fallback)).toContain(fileHref(badge));
  });

  it('prefers Sass to CSS, respects extensions and reports ambiguous files', () => {
    install('classic');
    write('src/skins/classic/styles.css', '.css { color: red; }');
    write('src/skins/classic/_styles.sass', '.sass\n  color: blue\n');
    expect(compileSlot('styles').css).toContain('.sass');
    expect(compileSlot('styles.css').css).toContain('.css');

    write('src/skins/classic/styles.scss', '.scss { color: green; }');
    expect(() => compileSlot('styles')).toThrow(/Ambiguous Sass stylesheet/);
  });

  it('loads an empty stylesheet for a missing module or for none', () => {
    expect(compileSlot().css).not.toContain('color:');
    install('classic');
    write(
      'src/skins/classic/components/card/_card-skin.scss',
      '.card { color: red; }',
    );
    expect(compileSlot('components/card/missing').css).not.toContain('color:');
    expect(compileSlot(undefined, 'none').css).not.toContain('color:');
  });

  it('reports the unknown active skin and installed names', () => {
    install('classic');
    process.env.EMULSIFY_SKIN = 'unknown';
    expect(() => resolveActiveSkin(project)).toThrow(
      /Unknown Emulsify skin "unknown".*Installed skins: classic/,
    );
  });

  it('reports the child and missing parent with the installed names', () => {
    install('night', { extends: 'missing' });
    expect(() => createSkinImporter({ projectDir: project })).toThrow(
      /Skin "night" extends missing skin "missing".*Installed skins: night/,
    );
  });

  it('reports the cycle and installed names', () => {
    install('classic', { extends: 'night' });
    install('night', { extends: 'classic' });
    expect(() =>
      createSkinImporter({ projectDir: project, skin: 'classic' }),
    ).toThrow(/classic -> night -> classic.*Installed skins: classic, night/);
  });

  it('rejects skin URLs from either a slot-loaded module or a direct skin file', () => {
    install('classic');
    const file = write(
      'src/skins/classic/components/card/_card-skin.scss',
      '@use "emulsify-skin:components/card/another";',
    );
    const message =
      /Skin stylesheets load their own files with relative paths. Only slots use emulsify-skin: URLs/;
    expect(() => compileSlot()).toThrow(message);
    expect(() =>
      compile(file, {
        importers: [createSkinImporter({ projectDir: project })],
      }),
    ).toThrow(message);
  });
});
