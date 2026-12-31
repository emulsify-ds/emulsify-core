/** @jest-environment node */

import {
  mkdtempSync,
  mkdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const sharedConfig = path.join(__dirname, 'eslint.config.js');

function lint(project, target = '.', config = sharedConfig) {
  return spawnSync(
    process.execPath,
    [
      path.join(__dirname, '../node_modules/eslint/bin/eslint.js'),
      '--config',
      config,
      '--format',
      'json',
      target,
    ],
    { cwd: project, encoding: 'utf8' },
  );
}

it.each([
  ['without', {}],
  ['with', { babelOptions: { parserOpts: { plugins: ['jsx'] } } }],
])(
  'parses JSX in .stories.js %s legacy babelOptions',
  (_label, parserOptions) => {
    const project = realpathSync(
      mkdtempSync(path.join(tmpdir(), 'emulsify-lint-jsx-')),
    );
    try {
      const config = path.join(project, 'eslint.config.mjs');
      writeFileSync(
        config,
        `import core from ${JSON.stringify(pathToFileURL(sharedConfig).href)};\n` +
          `export default [...core, ${JSON.stringify({ languageOptions: { parserOptions } })}];\n`,
      );
      const story = 'card.stories.js';
      writeFileSync(
        path.join(project, story),
        'export const decorators = [(Story) => <Story />];\n',
      );

      const result = lint(project, story, config);
      expect(JSON.parse(result.stdout)).toMatchObject([
        { errorCount: 0, fatalErrorCount: 0 },
      ]);
      expect(result.status).toBe(0);
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  },
);

it('ignores generated output while still linting authored components', () => {
  const project = realpathSync(
    mkdtempSync(path.join(tmpdir(), 'emulsify-lint-output-')),
  );
  const source = path.join(project, 'src/components/authored.js');
  try {
    for (const directory of ['dist', '.out', '.coverage', 'components']) {
      mkdirSync(path.join(project, directory));
      writeFileSync(
        path.join(project, directory, 'generated.js'),
        'invalid = ;',
      );
    }
    mkdirSync(path.dirname(source), { recursive: true });
    writeFileSync(source, 'export default true;\n');

    const valid = lint(project);
    expect(valid.status).toBe(0);
    expect(JSON.parse(valid.stdout).map(({ filePath }) => filePath)).toEqual([
      source,
    ]);

    writeFileSync(source, 'invalid = ;');
    const invalid = lint(project);
    expect(invalid.status).toBe(1);
    expect(JSON.parse(invalid.stdout)[0].fatalErrorCount).toBe(1);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

it.each([
  ['its root', '.', '.'],
  ['a subdirectory', 'config', 'src'],
])(
  'warns only for imports undeclared by the project and Core when run from %s',
  (_label, workingDirectory, target) => {
    const project = realpathSync(
      mkdtempSync(path.join(tmpdir(), 'emulsify-lint-dependencies-')),
    );
    const coreDependency = '@storybook/addon-themes';
    const projectDependency = 'consumer-dependency';
    const undeclaredDependency = 'undeclared-dependency';

    try {
      writeFileSync(
        path.join(project, 'package.json'),
        JSON.stringify({
          name: 'consumer-project',
          dependencies: {
            '@emulsify/core': '*',
            [projectDependency]: '1.0.0',
          },
        }),
      );
      mkdirSync(path.join(project, 'config'));
      const source = path.join(project, 'config/src');
      mkdirSync(source);
      writeFileSync(
        path.join(source, 'package.json'),
        JSON.stringify({ name: 'consumer-source', type: 'module' }),
      );
      const packages = [
        coreDependency,
        projectDependency,
        undeclaredDependency,
      ];
      writeFileSync(
        path.join(source, 'index.js'),
        packages.map((name) => `import '${name}';\n`).join(''),
      );
      for (const name of packages) {
        const installed = path.join(project, 'node_modules', name);
        mkdirSync(installed, { recursive: true });
        writeFileSync(
          path.join(installed, 'package.json'),
          JSON.stringify({ name, version: '1.0.0', main: 'index.js' }),
        );
        writeFileSync(
          path.join(installed, 'index.js'),
          'module.exports = {};\n',
        );
      }

      const result = lint(path.join(project, workingDirectory), target);
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)[0].messages).toEqual([
        expect.objectContaining({
          ruleId: 'import/no-extraneous-dependencies',
          severity: 1,
          message: expect.stringContaining(undeclaredDependency),
        }),
      ]);
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  },
);
