import { resolve } from 'node:path';

import { rebaseCopiedCss, rebaseCopiedJs } from './sdc-copy-references.js';

const copyFrom = (extension) =>
  resolve('dist', extension, 'card', 'card.' + extension);
const copyTo = (extension) =>
  resolve('components', 'card', 'card.' + extension);

describe('references in additive SDC copies', () => {
  it('uses the split CSS asset targets, keeping encoded paths and suffixes', () => {
    const css = [
      'a {background:url("../../assets/icon%20name.svg?variant=1#icon")}',
      String.raw`b {background:url(../../../assets/lean\ copy.svg#icon)}`,
      'c {background:url(#same),url(/static/kept.svg),url(//cdn/root.svg),url(data:image/png;base64,AAAA)}',
      'd::before {content:"url(../../assets/literal.svg)"}',
      'e {background:url(../../assets/icon$dollar.svg)}',
      '/*# sourceMappingURL=card.css.map */',
    ].join('\n');

    expect(rebaseCopiedCss(css, copyFrom('css'), copyTo('css'))).toBe(
      [
        'a {background:url("../../dist/assets/icon%20name.svg?variant=1#icon")}',
        String.raw`b {background:url(../../assets/lean\ copy.svg#icon)}`,
        'c {background:url(#same),url(/static/kept.svg),url(//cdn/root.svg),url(data:image/png;base64,AAAA)}',
        'd::before {content:"url(../../assets/literal.svg)"}',
        'e {background:url(../../dist/assets/icon$dollar.svg)}',
        '',
      ].join('\n'),
    );
  });

  it('rebases relative static and dynamic imports without changing bare imports and ordinary strings', () => {
    const entry = [
      'import { shared } from "../../assets/shared-DcIZ.js";',
      'import "drupal";',
      'export { x } from "./related.js";',
      'export * from "./helpers.js";',
      'const lazy = () => import(`../../assets/lazy-Kxi.js?v=3#lazy`);',
      'const literal = "../../assets/shared-DcIZ.js";',
      'const quoted = "//# sourceMappingURL=example.js.map";',
      '/*# sourceMappingURL=block.map */',
      '//# sourceMappingURL=card.js.map',
    ].join('\n');

    expect(rebaseCopiedJs(entry, copyFrom('js'), copyTo('js'))).toEqual(
      [
        'import { shared } from "../../dist/assets/shared-DcIZ.js";',
        'import "drupal";',
        'export { x } from "../../dist/js/card/related.js";',
        'export * from "../../dist/js/card/helpers.js";',
        'const lazy = () => import("../../dist/assets/lazy-Kxi.js?v=3#lazy");',
        'const literal = "../../assets/shared-DcIZ.js";',
        'const quoted = "//# sourceMappingURL=example.js.map";',
        '',
        '',
      ].join('\n'),
    );
  });

  it('rebases module-relative asset URLs and Vite preloads in relative-base builds', () => {
    const entry = [
      'const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["../../assets/lazy.js","../../css/lazy.css"])))=>i.map(i=>d[i]);',
      'const icon = new URL(`../../assets/icon%20name.svg?theme=1#glyph`, import.meta.url).href;',
      'const copied = import.meta.resolve("./another.js");',
      'const webpage = new URL("../../static/else.svg", window.location).href;',
      'const root = new URL("/assets/root.svg", import.meta.url).href;',
    ].join('\n');

    const copied = rebaseCopiedJs(entry, copyFrom('js'), copyTo('js'), {
      relativeBase: true,
    });

    expect(copied).toContain(
      'm.f=["../../dist/assets/lazy.js","../../dist/css/lazy.css"]',
    );
    expect(copied).toContain(
      'new URL("../../dist/assets/icon%20name.svg?theme=1#glyph", import.meta.url)',
    );
    expect(copied).toContain(
      'import.meta.resolve("../../dist/js/card/another.js")',
    );
    expect(copied).toContain(
      'new URL("../../static/else.svg", window.location)',
    );
    expect(copied).toContain('new URL("/assets/root.svg", import.meta.url)');
  });

  it('keeps absolute-base Vite preload tables for the existing helper', () => {
    const entry =
      'const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/lazy.js","css/lazy.css"])))=>i.map(i=>d[i]);';
    expect(rebaseCopiedJs(entry, copyFrom('js'), copyTo('js'))).toBe(entry);
  });
});
