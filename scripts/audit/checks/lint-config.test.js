/** @file Regression checks for ESLint and Stylelint migrations in authored configs. */

import { spawnSync } from 'node:child_process';
import { readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { auditLintConfig } from './lint-config.js';
import { applyAuditFixes } from '../fix.js';
import { resetFileReadCache } from '../lib/files.js';
import {
  makeTempProject,
  removeTempProject,
  writeFile,
} from '../test-utils.js';

const eslint = 'legacy-eslint-import-setting';
const stylelint = 'legacy-stylelint-bem-plugin';
const oldPlugin = 'stylelint-selector-bem-pattern';
const newPlugin = '@emulsify/core/stylelint/selector-bem-pattern';
const configDir = 'config/emulsify-core/';
let projectDir;

beforeEach(() => {
  resetFileReadCache();
  projectDir = makeTempProject();
  writeFile(
    projectDir,
    'project.emulsify.json',
    '{"project":{"platform":"none","name":"Lint","machineName":"lint"}}',
  );
  writeFile(projectDir, 'src/components/example/example.js', '');
});

afterEach(() => removeTempProject(projectDir));

function run(...flags) {
  const result = spawnSync(
    process.execPath,
    ['scripts/audit.js', '--root', projectDir, ...flags],
    { encoding: 'utf8' },
  );
  expect(result.error).toBeUndefined();
  expect(result.stderr).toBe('');
  return result;
}

function audit(...flags) {
  const { status, stdout } = run('--json', ...flags);
  return { status, ...JSON.parse(stdout) };
}

function migrate() {
  const context = { projectDir, sourceRoots: [] };
  const findings = auditLintConfig(context);
  return { findings, fixes: applyAuditFixes(findings, context) };
}

it('previews and fixes only ESLint settings and Stylelint plugins in project overrides', () => {
  const js = `import { defineConfig } from 'eslint/config';
import core from './base.js';
const unused = { settings: { 'import/unused': true } };
export default defineConfig([...core, {
  // Keep import/example in comments.
  settings: {
    'import/resolver': { node: { extensions: ['.jsx'] } },
    "import/ignore": ['[.]scss$'],
    'unrelated': { 'import/nested': true }
  },
  rules: { 'import/no-unresolved': 'error' }
}]);
`;
  const json = `{
  "plugins": ["other", "${oldPlugin}"],
  "rules": {
    "plugin/selector-bem-pattern": { "preset": "bem", "componentName": "${oldPlugin}" }
  }
}
`;
  const eslintPath = configDir + 'eslint.config.js';
  const stylelintPath = configDir + 'stylelintrc.config.json';
  const script = writeFile(projectDir, eslintPath, js);
  const styles = writeFile(projectDir, stylelintPath, json);
  const report = audit('--fail-on', 'warn');
  expect(report.status).toBe(1);
  expect(report.schemaVersion).toBe(1);
  expect(report.findings).toEqual([
    expect.objectContaining({
      id: eslint,
      severity: 'warn',
      path: eslintPath,
      line: 7,
    }),
    expect.objectContaining({
      id: eslint,
      severity: 'warn',
      path: eslintPath,
      line: 8,
    }),
    expect.objectContaining({
      id: stylelint,
      severity: 'warn',
      path: stylelintPath,
      line: 2,
    }),
  ]);
  const human = run('--fail-on', 'error');
  expect(human.status).toBe(0);
  expect(human.stdout).toContain('import-x/resolver');
  expect(human.stdout).toContain(newPlugin);
  const preview = audit('--fix', '--dry-run', '--fail-on', 'warn');
  expect(preview.status).toBe(1);
  expect(preview.fixes.applied).toHaveLength(3);
  expect(readFileSync(script, 'utf8')).toBe(js);
  expect(readFileSync(styles, 'utf8')).toBe(json);
  const fixed = audit('--fix', '--fail-on', 'warn');
  expect(fixed.status).toBe(0);
  expect(fixed.fixes.applied).toEqual(preview.fixes.applied);
  expect(readFileSync(script, 'utf8')).toBe(
    js
      .replace('import/resolver', 'import-x/resolver')
      .replace('import/ignore', 'import-x/ignore'),
  );
  expect(readFileSync(styles, 'utf8')).toBe(json.replace(oldPlugin, newPlugin));
  expect(audit('--fix').fixes).toEqual({
    dryRun: false,
    applied: [],
    skipped: [],
  });
});

it('retains surrounding bytes for flat arrays, exported aliases, overrides and plugin lists', () => {
  const cases = [
    [
      'eslint.config.cjs',
      'module.exports = [{settings:{"import/extensions":[".js"]}}];',
    ],
    [
      'config/eslint.config.mts',
      'const config = [{settings: {"import/ignore": []}}] satisfies Config[]; export default config;',
    ],
    [
      'config/emulsify-core/eslint.config.mjs',
      'export default defineConfig({extends: [{ settings: {"import/custom": true} }]});',
    ],
    ['stylelint.config.cjs', `module.exports = {plugins: ['${oldPlugin}']};`],
    [
      '.stylelintrc.mjs',
      `export default { overrides: [{ files: ['*.scss'], plugins: ["${oldPlugin}"] }] };`,
    ],
    [
      'config/.stylelintrc.json',
      `\uFEFF{\r\n  "plugins":["${oldPlugin}"]\r\n}\r\n`,
    ],
    [
      'package.json',
      `{"stylelint":{"plugins":["${oldPlugin}"]},"dependencies":{"${oldPlugin}":"1.0.0"}}`,
    ],
    [
      '.stylelintrc.yaml',
      `plugins:\n  - '${oldPlugin}' # use BEM\nrules:\n  test: '${oldPlugin}'\n`,
    ],
    ['.stylelintrc', `plugins:\n  - ${oldPlugin}\n`],
  ];

  for (const [path, source] of cases) writeFile(projectDir, path, source);
  const result = migrate();
  expect(result.fixes.applied).toHaveLength(cases.length);
  for (const [path, source] of cases) {
    const updated = source
      .replace('import/', 'import-x/')
      .replace(
        oldPlugin,
        path === '.stylelintrc' ? JSON.stringify(newPlugin) : newPlugin,
      );
    expect(readFileSync(join(projectDir, path), 'utf8')).toBe(updated);
  }
});

it('leaves shared, conflicting and dynamic settings for manual review', () => {
  const source = `
const shared = {'import/ignore': []};
export default [
  { settings: shared, rules: shared },
  { settings: {'import/resolver': {}, 'import-x/resolver': {}} },
  { settings: { [dynamic]: value, 'import/extensions': [] } },
  { settings: { ['import/' + name]: value } },
];
`;
  const file = writeFile(projectDir, 'eslint.config.js', source);
  const { findings, fixes } = migrate();
  expect(findings.map(({ id }) => id)).toEqual([eslint, eslint, eslint]);
  expect(fixes.applied).toEqual([]);
  expect(readFileSync(file, 'utf8')).toBe(source);
});

it('ignores unexported code, lookalike values, malformed configs and configs in dependencies', () => {
  writeFile(
    projectDir,
    'eslint.config.js',
    'export default [{rules: {"import/no-unresolved":"error"}, settings: {"import-x/ignore": ["import/foo"]}}];',
  );
  writeFile(projectDir, 'config/eslint.config.js', 'export default [');
  writeFile(
    projectDir,
    '.stylelintrc.json',
    `{"rules":{"plugin/selector-bem-pattern":"${oldPlugin}"}}`,
  );
  writeFile(
    projectDir,
    'package.json',
    `{"dependencies":{"${oldPlugin}":"1.0.0"}}`,
  );
  writeFile(
    projectDir,
    'stylelint.config.js',
    `throw new Error('never execute configs'); const unused = { plugins: ['${oldPlugin}'] }; export default {plugins: ['other-${oldPlugin}', getPlugin('${oldPlugin}')]};`,
  );
  writeFile(
    projectDir,
    'node_modules/example/eslint.config.js',
    'export default [{settings:{"import/ignore":[]}}];',
  );
  const result = migrate();
  expect(result.findings).toEqual([]);
  expect(result.fixes.applied).toEqual([]);
});

it('reports a linked project config without offering to rewrite its target', () => {
  const source = `{"plugins":["${oldPlugin}"]}`;
  const target = writeFile(projectDir, 'config/shared.json', source);
  symlinkSync(target, join(projectDir, '.stylelintrc.json'), 'file');
  const result = migrate();
  expect(result.findings.map(({ id }) => id)).toEqual([stylelint]);
  expect(result.fixes.applied).toEqual([]);
  expect(readFileSync(target, 'utf8')).toBe(source);
});
