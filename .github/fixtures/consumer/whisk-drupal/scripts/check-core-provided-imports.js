/**
 * Verify the packed shared ESLint config reports only the unlisted import.
 */
import assert from 'node:assert/strict';
import { ESLint } from 'eslint';
import coreManifest from '@emulsify/core/package.json' with { type: 'json' };
import consumerManifest from '../package.json' with { type: 'json' };
import '../config/core-provided-imports.js';

const declarationFields = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
];
const declares = (manifest, name) =>
  declarationFields.some((field) => Object.hasOwn(manifest[field] || {}, name));

for (const name of ['storybook', 'js-yaml', 'picocolors']) {
  assert.equal(declares(consumerManifest, name), false, name);
}
assert.equal(declares(coreManifest, 'picocolors'), false);

const eslint = new ESLint({
  overrideConfigFile: 'config/emulsify-core/eslint.config.js',
});
const [{ messages }] = await eslint.lintFiles([
  'config/core-provided-imports.js',
]);
assert.deepEqual(
  messages.map(({ ruleId, severity }) => ({ ruleId, severity })),
  [{ ruleId: 'import/no-extraneous-dependencies', severity: 1 }],
  JSON.stringify(messages, null, 2),
);
assert.match(messages[0].message, /'picocolors'/u);
