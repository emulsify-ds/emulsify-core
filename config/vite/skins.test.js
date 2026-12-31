/**
 * @file Active skin selection and Sass slot integration.
 */

import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { compile, compileString } from 'sass';

import { resetProjectConfigCache } from './project-config.js';
import { createSkinImporter, listSkins, resolveActiveSkin } from './skins.js';

const fileHref = (file) => pathToFileURL(file).href;
const hrefs = (result) => result.loadedUrls.map((url) => url.href);

describe('project skins', () => {
  let tempRoot;
  let requestedRoot;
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
    requestedRoot = mkdtempSync(join(tmpdir(), 'emulsify-skins-'));
    // Sass reports the expanded Windows path even when TEMP uses an 8.3 name.
    tempRoot = realpathSync.native(requestedRoot);
    project = join(tempRoot, 'project');
    directory = 'src/skins';
    mkdirSync(join(project, directory), { recursive: true });
    originalSkin = process.env.EMULSIFY_SKIN;
    delete process.env.EMULSIFY_SKIN;
  });

  afterEach(() => {
    if (originalSkin === undefined) delete process.env.EMULSIFY_SKIN;
    else process.env.EMULSIFY_SKIN = originalSkin;
    resetProjectConfigCache();
    rmSync(tempRoot, { recursive: true, force: true });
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

  it('loads the closest module, falls back through parents and tracks stylesheet URLs', () => {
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

  it('loads package modules when the checkout is nested under a skins directory', () => {
    project = join(tempRoot, 'skins/classic/checkout');
    install('classic');
    write(
      'src/skins/classic/components/card/_card-skin.scss',
      '.packaged { color: red; }',
    );
    expect(compileSlot().css).toContain('color: red');
  });

  it('searches both locations for each skin before trying its parent', () => {
    install('classic');
    install('night', { extends: 'classic' });
    install('contrast', { extends: 'night' });
    const parent = write(
      'src/components/card/skins/classic/_card-skin.scss',
      '.parent { color: red; }',
    );
    const child = write(
      'src/skins/night/components/card/card-skin.scss',
      '.child-package { color: blue; }',
    );
    const grandchild = write(
      'src/components/card/skins/contrast/card-skin/_index.scss',
      '.grandchild { color: green; }',
    );

    expect(hrefs(compileSlot(undefined, 'classic'))).toContain(
      fileHref(parent),
    );
    expect(hrefs(compileSlot(undefined, 'night'))).toContain(fileHref(child));
    expect(hrefs(compileSlot(undefined, 'contrast'))).toContain(
      fileHref(grandchild),
    );

    write('src/components/card/skins/contrast/card-skin/_index.scss', '');
    expect(compileSlot(undefined, 'contrast').css).not.toContain('color:');
  });

  it.each(['_card-skin.scss', 'card-skin.scss', 'card-skin/index.scss'])(
    'loads the beside module %s from the containing slot directory',
    (module) => {
      install('classic');
      const beside = write(
        'src/atoms/card/skins/classic/' + module,
        '@use "./marker"; .beside { color: marker.$ink; }',
      );
      write(
        'src/atoms/card/skins/classic/' + dirname(module) + '/_marker.scss',
        '$ink: green;',
      );
      const slot = write(
        'src/atoms/card/_card-skin.scss',
        '@forward "emulsify-skin:components/card/card-skin";',
      );
      const result = compile(slot, {
        importers: [
          createSkinImporter({ projectDir: join(requestedRoot, 'project') }),
        ],
      });
      expect(result.css).toContain('color: green');
      expect(hrefs(result)).toContain(fileHref(beside));
    },
  );

  it('reports the matching beside and package files for the same skin', () => {
    install('classic');
    const beside = write(
      'src/components/card/skins/classic/_card-skin.scss',
      '',
    );
    const packaged = write(
      'src/skins/classic/components/card/card-skin/index.scss',
      '',
    );
    const compileDuplicate = () => compileSlot();
    expect(compileDuplicate).toThrow(/Skin "classic" has two modules for slot/);
    expect(compileDuplicate).toThrow(beside);
    expect(compileDuplicate).toThrow(packaged);
  });

  it.each(['module', 'skin directory'])(
    'rejects a beside %s that is symlinked outside its skin folder',
    (target) => {
      install('classic');
      const outside = write(
        'src/base/_outside.scss',
        '.escaped { color: red; }',
      );
      const skins = join(project, 'src/components/card/skins');
      mkdirSync(skins, { recursive: true });
      if (target === 'module') {
        mkdirSync(join(skins, 'classic'));
        symlinkSync(outside, join(skins, 'classic/_card-skin.scss'), 'file');
      } else {
        write('src/base/_card-skin.scss', '.escaped { color: red; }');
        symlinkSync(dirname(outside), join(skins, 'classic'), 'junction');
      }
      expect(() => compileSlot()).toThrow(
        /Emulsify skin slot resolves outside its skin/,
      );
    },
  );

  it('rejects skin URLs from a beside module or its relative dependency', () => {
    install('classic');
    const beside = write(
      'src/components/card/skins/classic/_card-skin.scss',
      '@use "./helper";',
    );
    write(
      'src/components/card/skins/classic/_helper.scss',
      '@use "emulsify-skin:components/card/another";',
    );
    const message = /Only slots use emulsify-skin: URLs/;
    expect(() => compileSlot()).toThrow(message);
    write(
      'src/components/card/skins/classic/_card-skin.scss',
      '@use "emulsify-skin:components/card/another";',
    );
    expect(() =>
      compile(beside, {
        importers: [createSkinImporter({ projectDir: project, skin: 'none' })],
      }),
    ).toThrow(message);
  });

  it('ignores adjacent folders for skins without a matching installation', () => {
    install('classic');
    write(
      'src/components/card/skins/uninstalled/_card-skin.scss',
      '.ignored { color: blue; }',
    );
    const result = compileSlot();
    expect(result.css).not.toContain('.ignored');
    expect(listSkins(project).map(({ name }) => name)).toEqual(['classic']);
    expect(() => compileSlot(undefined, 'uninstalled')).toThrow(
      /Unknown Emulsify skin "uninstalled"/,
    );
  });

  it.each(['src', 'project'])(
    'mirrors the slot path from the %s root for a load without a containing URL',
    (layout) => {
      if (layout === 'project') {
        rmSync(join(project, 'src'), { recursive: true });
        directory = 'skins';
      }
      install('classic');
      const folder = layout === 'src' ? 'src/' : '';
      const beside = write(
        folder + 'components/card/skins/classic/_card-skin.scss',
        '.beside { color: green; }',
      );
      const result = compileString(
        '@use "emulsify-skin:components/card/card-skin";',
        { importers: [createSkinImporter({ projectDir: project })] },
      );
      expect(result.css).toContain('color: green');
      expect(hrefs(result)).toContain(fileHref(beside));
    },
  );

  it.each(['real', 'symlinked'])(
    'loads shared Sass once through a %s project path without Vite',
    (projectPathType) => {
      install('classic');
      install('night', { extends: 'classic' });
      write('src/base/_index.scss', '$ink: blue; .base { color: $ink; }');
      write('src/base/_forwarded.scss', '.forwarded { color: green; }');
      write('src/base/_legacy.scss', '.legacy { color: red; }');
      write(
        'src/components/card/card.scss',
        '@use "card-structure";\n@use "card-skin";',
      );
      write('src/components/card/_card-structure.scss', '@use "../../base";');
      write(
        'src/components/card/_card-skin.scss',
        '@forward "emulsify-skin:components/card/card-skin";',
      );
      write(
        'src/skins/classic/components/card/_card-skin.scss',
        [
          '@use "../../../../base";',
          '@forward "../../../../base/forwarded";',
          '@import "../../../../base/legacy";',
          '.card { color: base.$ink; }',
        ].join('\n'),
      );

      const projectDir =
        projectPathType === 'real' ? project : join(tempRoot, 'linked-project');
      if (projectDir !== project) symlinkSync(project, projectDir, 'junction');

      const result = compile(
        join(projectDir, 'src/components/card/card.scss'),
        {
          importers: [createSkinImporter({ projectDir, skin: 'night' })],
          loadPaths: [join(projectDir, 'src')],
          silenceDeprecations: ['import'],
        },
      );

      expect(result.css.match(/\.base\s*\{/g)).toHaveLength(1);
      expect(result.css).toContain('.card {\n  color: blue;');
      expect(result.css).toContain('.forwarded');
      expect(result.css).toContain('.legacy');
      expect(hrefs(result)).toContain(
        fileHref(join(projectDir, 'src/base/_index.scss')),
      );
    },
  );

  it('rejects a slot that resolves through a symlink outside its skin', () => {
    install('classic');
    write('src/base/_escape.scss', '.escaped { color: red; }');
    symlinkSync(
      join(project, 'src/base'),
      join(project, 'src/skins/classic/outside'),
      'junction',
    );

    expect(() => compileSlot('outside/escape')).toThrow(
      /Emulsify skin slot resolves outside its skin: outside\/escape/,
    );
  });

  it('prefers Sass to CSS, respects extensions and reports ambiguous files', () => {
    install('classic');
    write('src/skins/classic/styles.css', '.css { color: red; }');
    write('src/skins/classic/_styles.sass', '.sass\n  color: blue\n');
    write('src/skins/classic/__styles.sass', '.other\n  color: green\n');
    expect(compileSlot('styles').css).toContain('.sass');
    expect(compileSlot('styles.css').css).toContain('.css');

    write('src/skins/classic/styles.scss', '.scss { color: green; }');
    expect(() => compileSlot('styles')).toThrow(/Ambiguous Sass stylesheet/);
  });

  it('uses the same import-only partial as a direct Sass import', () => {
    install('classic');
    write('src/skins/classic/_styles.import.scss', '.legacy { color: red; }');
    write(
      'src/skins/classic/_styles.import.import.scss',
      '.other { color: green; }',
    );
    const entry = write(
      'src/components/card/card.scss',
      '@import "emulsify-skin:styles";',
    );
    const { css } = compile(entry, {
      importers: [createSkinImporter({ projectDir: project })],
      silenceDeprecations: ['import'],
    });
    expect(css).toContain('.legacy');
    expect(css).not.toContain('.other');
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
