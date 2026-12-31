import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ESLint } from 'eslint';
import { resolveConfig } from 'prettier';
import stylelint from 'stylelint';

const story = 'src/components/badge/badge.stories.js';
const eslint = await new ESLint().calculateConfigForFile(story);
assert.equal(eslint.rules['no-alert'][0], 2);
assert.equal(eslint.rules['import/no-extraneous-dependencies'][0], 1);

const styles = await stylelint.resolveConfig('src/components/badge/badge.scss');
assert.deepEqual(styles.rules['color-named'], ['never']);
assert.ok(styles.rules['prettier/prettier']);

const prettier = await resolveConfig(story);
assert.equal(prettier.printWidth, 100);
assert.equal(prettier.singleQuote, true);

const css = readFileSync('dist/components/badge/css/badge.css', 'utf8');
assert.match(css, /padding:\s*12px/);
assert.match(css, /-webkit-user-select:\s*all/);

const utilities = readFileSync('dist/tailwind.css', 'utf8');
assert.match(utilities, /\.flex\s*\{\s*display:\s*flex/);
