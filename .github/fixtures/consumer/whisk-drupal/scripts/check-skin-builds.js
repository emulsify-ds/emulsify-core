/** @file Check both skin module layouts through the packed Core build. */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parse } from 'postcss';

const output = 'components/skin-card/skin-card.css';

for (const [skin, color] of [
  ['classic', 'red'],
  ['night', '#00f'],
  ['none', null],
]) {
  execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'build'], {
    env: { ...process.env, EMULSIFY_SKIN: skin },
    stdio: 'inherit',
  });

  const css = parse(readFileSync(output, 'utf8'), { from: output });
  const declarations = [];
  css.walkDecls(({ parent, prop, value }) => {
    declarations.push([parent.parent.params, parent.selector, prop, value]);
  });

  const expected = [
    ['emulsify.skin-card.structure', '.skin-card', 'display', 'grid'],
  ];
  if (color) {
    expected.push(
      ['emulsify.skin-card.skin', '.skin-card', 'color', color],
      ['emulsify.skin-card.skin', '.skin-card__badge', 'color', 'purple'],
    );
  }

  assert.deepEqual(declarations, expected, `Unexpected CSS for skin "${skin}"`);
}
