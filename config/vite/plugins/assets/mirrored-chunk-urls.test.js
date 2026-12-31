/**
 * @file Tests for imports in JavaScript mirrored to Drupal components.
 */

import { parse } from '@babel/parser';

import { mirroredChunkUrls } from './mirrored-chunk-urls.js';

it('rebases literal dynamic imports but leaves runtime paths alone', () => {
  const plugin = mirroredChunkUrls({
    projectDir: process.cwd(),
    isMirrored: (file) => file.startsWith('components/'),
  });
  const entry = {
    type: 'chunk',
    fileName: 'components/card/card.js',
    imports: [],
    dynamicImports: ['assets/shared.js'],
    code: [
      'import("../../assets/shared.js");',
      'import(`../../assets/shared.js`);',
      'import(`../../assets/sha\\u0072ed.js`);',
      'import(`../../assets/shared.js${suffix}`);',
      'import(path);',
    ].join('\n'),
  };

  plugin.generateBundle.handler.call(
    {
      parse: (code) =>
        parse(code, { sourceType: 'module', plugins: ['estree'] }),
    },
    { format: 'es' },
    { [entry.fileName]: entry, 'assets/shared.js': { type: 'asset' } },
  );

  expect(entry.code.split('\n')).toEqual([
    'import("../../dist/assets/shared.js");',
    'import("../../dist/assets/shared.js");',
    'import("../../dist/assets/shared.js");',
    'import(`../../assets/shared.js${suffix}`);',
    'import(path);',
  ]);
});
