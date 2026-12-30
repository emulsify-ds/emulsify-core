/**
 * @file ESLint flat configuration for Emulsify Core.
 */

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import js from '@eslint/js';
import importPlugin from 'eslint-plugin-import-x';
import pluginSecurity from 'eslint-plugin-security';
import eslintPluginPrettierRecommended from 'eslint-plugin-prettier/recommended';

// Find the project's manifest when ESLint is run from a subdirectory.
function projectPackageDirectory(cwd) {
  let directory = cwd;
  while (!existsSync(join(directory, 'package.json'))) {
    const parent = dirname(directory);
    if (parent === directory) return cwd;
    directory = parent;
  }
  return directory;
}

export default [
  {
    ignores: ['dist/**', '.out/**', '.coverage/**', 'components/**'],
  },
  // Start with core and plugin recommendations before project overrides.
  js.configs.recommended,

  {
    plugins: { import: importPlugin },
    // Keep the shared rule names and defaults used by project overrides.
    rules: {
      'import/no-unresolved': 'error',
      'import/named': 'error',
      'import/namespace': 'error',
      'import/default': 'error',
      'import/export': 'error',
      'import/no-named-as-default': 'warn',
      'import/no-named-as-default-member': 'warn',
      'import/no-duplicates': 'warn',
    },
  },
  pluginSecurity.configs.recommended,
  eslintPluginPrettierRecommended,

  {
    name: 'emulsify-core-config',
    languageOptions: {
      sourceType: 'module',
      ecmaVersion: 'latest',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: {
        expect: true,
        it: true,
        describe: true,
      },
    },

    files: ['**/*.{js,mjs,cjs}'],

    ignores: ['**/*.min.js', '**/node_modules/**/*'],

    rules: {
      // Keep historical project conventions while tuning noisy security
      // heuristics that flag intentional file-generation and source-scanning
      // patterns throughout this tooling package.
      strict: 0,
      'consistent-return': 'off',
      'security/detect-non-literal-fs-filename': 'off',
      'security/detect-non-literal-regexp': 'off',
      'security/detect-object-injection': 'off',
      'security/detect-unsafe-regex': 'off',
      'no-underscore-dangle': 'off',
      'max-nested-callbacks': ['warn', 3],
      'import/extensions': 'off',
      'import/no-unresolved': 'off',
      'import/no-extraneous-dependencies': [
        'warn',
        {
          packageDir: [
            projectPackageDirectory(process.cwd()),
            fileURLToPath(new URL('..', import.meta.url)),
          ],
        },
      ],
      'import/no-mutable-exports': 'warn',
      // Preserve the shared defaults used before ESLint v10.
      'no-unassigned-vars': 'off',
      'no-useless-assignment': 'off',
      'preserve-caught-error': 'off',
      'no-plusplus': ['warn', { allowForLoopAfterthoughts: true }],
      'no-param-reassign': 'off',
      'no-prototype-builtins': 'off',
      'prettier/prettier': ['error', { singleQuote: true }],
      'no-unused-vars': 'warn',
      'no-undef': 'off',
      'operator-linebreak': [
        'error',
        'after',
        { overrides: { '?': 'ignore', ':': 'ignore' } },
      ],
      quotes: ['error', 'single'],
    },

    settings: {
      'import-x/ignore': ['\\.(scss|less|css)$'],
      'import-x/resolver': {
        node: {
          extensions: ['.js', '.jsx'],
          moduleDirectory: ['src', 'node_modules'],
        },
      },
    },
  },
];
