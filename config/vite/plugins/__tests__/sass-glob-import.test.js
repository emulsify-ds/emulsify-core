/**
 * @file Sass glob import compatibility in the shared Vite plugin chain.
 */

import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { makeTempProject } from '../../test-utils/plugins.js';
import { sassGlobImports } from '../sass-glob-import.js';

describe('Sass glob imports', () => {
  const plugin = sassGlobImports();
  let project;
  let warn;

  beforeEach(() => {
    project = makeTempProject();
    mkdirSync(join(project, 'parts', 'directory.scss'), { recursive: true });
    for (const file of ['Zulu.sass', 'alpha.scss', 'readme.md', 'plain.css']) {
      writeFileSync(join(project, 'parts', file), '');
    }
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(project, { recursive: true, force: true });
  });

  it('expands only Sass files before compilation, sorted using English collation', () => {
    expect(plugin.enforce).toBe('pre');
    expect(
      plugin.transform('@use "./parts/*";', join(project, 'main.scss')),
    ).toEqual({
      code: '@use "parts/alpha.scss";\n@use "parts/Zulu.sass";',
      map: null,
    });
  });

  it('preserves comments once around each expansion and processes all rules in a direct request', () => {
    const source = [
      '/* before */@import "./parts/*"; // after',
      '@use "./parts/*.sass";',
      '@include meta.load-css("./parts/**/*.scss"); /* tail */',
    ];
    expect(
      plugin.transform(source.join('\n'), join(project, 'main.scss?direct'))
        .code,
    ).toBe(
      [
        '/* before */',
        '@import "parts/alpha.scss";',
        '@import "parts/Zulu.sass";',
        ' // after',
        '@use "parts/Zulu.sass";',
        '@include meta.load-css("parts/alpha.scss");',
        ' /* tail */',
      ].join('\n'),
    );
  });

  it.each(['main.sass', 'main.sass?direct'])(
    'omits semicolons in %s',
    (file) => {
      const source = [
        '@use "./parts/*.scss"',
        '@import "./parts/*.sass"',
        '@include meta.load-css("./parts/*")',
      ];
      expect(
        plugin.transform(source.join('\n'), join(project, file)).code,
      ).toBe(
        [
          '@use "parts/alpha.scss"',
          '@import "parts/Zulu.sass"',
          '@include meta.load-css("parts/alpha.scss")',
          '@include meta.load-css("parts/Zulu.sass")',
        ].join('\n'),
      );
    },
  );

  it('allows the glob argument to start on the next line', () => {
    const input = '@use\n  "./parts/*.scss";';
    expect(plugin.transform(input, join(project, 'main.scss')).code).toBe(
      '@use "parts/alpha.scss";',
    );
  });

  it('makes absolute matches relative to the importing file', () => {
    const pattern = join(project, 'parts', '*.scss');
    const id = join(project, 'main.scss');
    expect(plugin.transform(`@use "${pattern}";`, id).code).toBe(
      '@use "parts/alpha.scss";',
    );
  });

  it('skips directory links even when their names end in .scss', () => {
    symlinkSync(
      join(project, 'parts', 'directory.scss'),
      join(project, 'parts', 'linked.scss'),
      'junction',
    );
    const id = join(project, 'main.scss');
    expect(plugin.transform('@use "./parts/*.scss";', id).code).toBe(
      '@use "parts/alpha.scss";',
    );
  });

  it('preserves nested indented Sass when one rule becomes several', () => {
    const input = '.example\n  @include meta.load-css("./parts/*")';
    expect(plugin.transform(input, join(project, 'main.sass')).code).toBe(
      [
        '.example',
        '  @include meta.load-css("parts/alpha.scss")',
        '  @include meta.load-css("parts/Zulu.sass")',
      ].join('\n'),
    );
  });

  it('normalizes Windows separators and resolves paths relative to the importer', () => {
    mkdirSync(join(project, 'styles'));
    const id = join(project, 'styles', 'main.scss').replaceAll('/', '\\');
    expect(plugin.transform('@use "..\\parts\\*.scss";', id).code).toBe(
      '@use "../parts/alpha.scss";',
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it('warns only for a missing base directory and drops empty expansions', () => {
    const id = join(project, 'main.scss');
    expect(plugin.transform('@use "./parts/missing-*.scss";', id).code).toBe(
      '',
    );
    expect(plugin.transform('@use "./missing/**/*.scss";', id).code).toBe('');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'Sass Glob Import: Directories don\'t exist for the glob pattern "./missing/**/*.scss"',
      ),
    );
  });

  it.each([
    [
      'main.scss',
      '@use "sass:meta";\n@use "./parts/alpha.scss";\n// @use "./parts/*";\n',
    ],
    ['main.sass', '@use "sass:meta"\n@import "./parts/alpha.scss"'],
    ['main.css', '@import "./parts/*";'],
    ['main.scss?raw', '@use "./parts/*";'],
  ])('leaves %s unchanged without a supported glob rule', (file, source) => {
    expect(plugin.transform(source, join(project, file))).toEqual({
      code: source,
      map: null,
    });
    expect(warn).not.toHaveBeenCalled();
  });
});
