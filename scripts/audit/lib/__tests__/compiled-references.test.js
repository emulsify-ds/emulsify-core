/**
 * @file Source ranges for compiled paths in Drupal and WordPress declarations.
 */

import { compiledReferences } from '../compiled-references.js';

function references(file, source) {
  const results = compiledReferences(file, source);
  return results.map(({ start, end, path, line, unsafe }) => {
    expect(source.slice(start, end)).toBe(path);
    expect(line).toBe(source.slice(0, start).split('\n').length);
    return [path, line, !!unsafe];
  });
}

describe('compiledReferences', () => {
  it('tracks only library asset keys through flow maps, comments, BOM and CRLF', () => {
    const source = [
      '\uFEFF# dist/css/src/theme.css',
      'global:',
      '  css:',
      '    theme:',
      '      "./dist/css/src/theme.css?v=3#theme": {media: all}',
      '    base: {components/card/card.css: {}}',
      '  js:',
      '    \x27/dist/js/navigation.js\x27: {attributes: {title: dist/ignore.js}}',
      '    https://cdn.example/dist/remote.js: {type: external}',
      '  dependencies: [dist/not-a-file.js]',
      'other: { js: {dist/module.mjs: {}, dist/common.cjs: {}} }',
    ].join('\r\n');
    expect(references('test.libraries.yml', source)).toEqual([
      ['dist/css/src/theme.css', 5, false],
      ['components/card/card.css', 6, false],
      ['dist/js/navigation.js', 8, false],
      ['dist/module.mjs', 11, false],
      ['dist/common.cjs', 11, false],
    ]);
    expect(compiledReferences('test.libraries.yml', source)[0].start).toBe(
      source.lastIndexOf('dist/css/src/theme.css'),
    );
  });

  it('returns nested override keys and values, extension lists and editor styles', () => {
    const source = [
      'name: dist/ignore.css',
      'libraries-override:',
      '  base/theme:',
      '    css:',
      '      theme: {dist/old.css: "./dist/new.css?rev=1"}',
      '    js:',
      '      dist/drop.js: false',
      'libraries-extend:',
      '  base/ui: [theme/global, /components/ui/ui.js]',
      'ckeditor5-stylesheets:',
      '  - dist/editor.css # dist/editor.css',
      '  - \x27dist/editor.css#second\x27',
      'unrelated: {libraries-override: [dist/ignore.css]}',
    ].join('\n');
    expect(references('theme.info.yml', source)).toEqual([
      ['dist/old.css', 5, false],
      ['dist/new.css', 5, false],
      ['dist/drop.js', 7, false],
      ['components/ui/ui.js', 9, false],
      ['dist/editor.css', 11, false],
      ['dist/editor.css', 12, false],
    ]);
  });

  it('keeps non-code file paths and excludes library names and outside URLs', () => {
    const source = [
      'libraries-override:',
      '  theme/global:',
      '    dist/components/card/card.twig: components/card/card.twig',
      '    dist/lang/en.yaml: false',
      'libraries-extend:',
      '  theme/global: [components/hero, dist/foundation/guide.mdx, dist/media/icon.svg, //dist/remote.js]',
    ].join('\n');
    expect(references('theme.info.yml', source)).toEqual([
      ['dist/components/card/card.twig', 3, false],
      ['components/card/card.twig', 3, false],
      ['dist/lang/en.yaml', 4, false],
      ['dist/foundation/guide.mdx', 6, false],
      ['dist/media/icon.svg', 6, false],
    ]);
  });

  it('identifies competing YAML keys within their own mapping only', () => {
    const source = [
      'libraries-override:',
      '  one: {"./dist/before.js?v=1": dist/value.js, ./dist/after.js?v=1: false, unrelated: 1}',
      '  two: {dist/before.js: false}',
    ].join('\n');
    const [before, value, after, other] = compiledReferences(
      'theme.info.yml',
      source,
    );
    expect(before.mapping).toBe(source.indexOf('{'));
    expect(before.key).toBe('./dist/before.js?v=1');
    expect(before.keys).toEqual([
      './dist/before.js?v=1',
      './dist/after.js?v=1',
      'unrelated',
    ]);
    expect(value).not.toHaveProperty('mapping');
    expect(value).not.toHaveProperty('keys');
    expect(after.mapping).toBe(before.mapping);
    expect(after.keys).toBe(before.keys);
    expect(other.mapping).toBe(source.lastIndexOf('{'));
    expect(other.keys).toEqual(['dist/before.js']);
  });

  it('avoids fixing shared YAML anchors and ignores malformed documents', () => {
    const source = [
      'libraries-override:',
      '  theme/global: &styles',
      '    dist/old.css: dist/replacement.css',
      '  theme/other: *styles',
      'ckeditor5-stylesheets: [!!str dist/editor.css]',
    ].join('\n');
    expect(references('theme.info.yml', source)).toEqual([
      ['dist/old.css', 3, true],
      ['dist/replacement.css', 3, true],
      ['dist/editor.css', 5, true],
    ]);
    expect(compiledReferences('theme.info.yml', source + '\nbad: [')).toEqual(
      [],
    );
    expect(compiledReferences('other.yml', source)).toEqual([]);
  });

  it('reads literal source arguments with nested handles and theme URI helpers', () => {
    const source = [
      '<?php',
      'wp_enqueue_style("dist/handle.css", "./dist/base.css?v=1", ["dist/dep.css"]);',
      'wp_register_script(',
      '  handle("first", ["second", "third"]),',
      '  get_theme_file_uri( \x27/components/card/card.js\x27 ), null );',
      '\\wp_enqueue_script("nav", get_template_directory_uri() /* theme */ . "/dist/nav.js#top");',
      'wp_register_style("global", get_stylesheet_directory_uri() . "/dist/global.css");',
      'WP_ENQUEUE_STYLE("theme", get_theme_file_uri() . "/dist/theme.css");',
      'wp_enqueue_script("nav", "dist/nav.js");',
    ].join('\n');
    expect(references('functions.php', source)).toEqual([
      ['dist/base.css', 2, false],
      ['components/card/card.js', 5, false],
      ['dist/nav.js', 6, false],
      ['dist/global.css', 7, false],
      ['dist/theme.css', 8, false],
      ['dist/nav.js', 9, false],
    ]);
  });

  it('ignores non-PHP text, comments, strings, method calls and dynamic expressions', () => {
    const call = 'wp_enqueue_script("theme", "dist/fake.js");';
    expect(references('functions.php', '<pre>' + call + '</pre>')).toEqual([]);
    const source = [
      '<p>' + call + '</p>',
      '<?php',
      '/*\n' + call + '\n*/',
      '// ' + call,
      '# ' + call,
      `echo '${call}';`,
      '$text = <<<EXAMPLE',
      call,
      'EXAMPLE;',
      '$theme->' + call,
      'Example::' + call,
      'Custom\\' + call,
      '$' + call,
      'wp_enqueue_script("theme", "dist/$name.js");',
      'wp_enqueue_style("theme", $prefix . "/dist/foo.css");',
      'wp_register_style("theme", "dist/styles.css" . $suffix);',
      'wp_register_script("theme", $ok ? "dist/a.js" : "dist/b.js");',
      'wp_register_script("theme", get_theme_file_uri($file));',
      'wp_enqueue_style("theme", "https://example.com/dist/foo.css");',
      'wp_enqueue_style("theme", "dist/../private.css");',
      'wp_register_style("theme", "dist/file.txt");',
      'wp_register_script("theme", "dist/good.js");',
      '?>',
      call,
    ].join('\n');
    expect(references('functions.php', source)).toEqual([
      ['dist/good.js', 24, false],
    ]);
  });
});
