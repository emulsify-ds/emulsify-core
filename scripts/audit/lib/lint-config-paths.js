/** @file Authored lint configs shared by discovery and the audit write allowlist. */

const scripts = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'];
const directories = ['', 'config/', 'config/emulsify-core/'];

export const LINT_CONFIG_PATHS = Object.freeze([
  ...directories.flatMap((directory) =>
    scripts.map((extension) => directory + 'eslint.config.' + extension),
  ),
  ...directories.flatMap((directory) => [
    directory + '.stylelintrc',
    ...['.stylelintrc', 'stylelint.config', 'stylelintrc.config'].flatMap(
      (name) =>
        [...scripts, 'json', 'yaml', 'yml'].map(
          (extension) => directory + name + '.' + extension,
        ),
    ),
  ]),
  'package.json',
]);
