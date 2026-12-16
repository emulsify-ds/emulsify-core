/** @file CLI regression tests for migrating a project's Jest environment. */

import { spawnSync } from 'node:child_process';
import { readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempProject, removeTempProject, writeFile } from './test-utils.js';

const auditScript = join(process.cwd(), 'scripts/audit.js');
const findingId = 'legacy-jest-jsdom-environment';
const oldEnvironment = 'jsdom';
const replacement = '@emulsify/core/jest-environment-jsdom';
const whiskPath = 'config/jest.config.js';
const whiskConfig = `export default {
  // Preserve this comment and the rest of the config.
  testEnvironment: 'jsdom',
  testMatch: ['<rootDir>/{components,src}/**/*.test.js'],
};
`;

describe('audit CLI Jest environment migration', () => {
  let projectDir;

  beforeEach(() => {
    projectDir = makeTempProject();
    writeFile(
      projectDir,
      'project.emulsify.json',
      '{"project":{"platform":"none","name":"Jest fixture","machineName":"jest_fixture"}}',
    );
    writeFile(projectDir, 'src/components/example/example.js', '');
  });

  afterEach(() => {
    removeTempProject(projectDir);
  });

  function run(...flags) {
    const result = spawnSync(
      process.execPath,
      [auditScript, '--root', projectDir, ...flags],
      { encoding: 'utf8' },
    );
    expect(result.error).toBeUndefined();
    expect(result.stderr).toBe('');
    return result;
  }

  function audit(...flags) {
    const result = run('--json', ...flags);
    const report = JSON.parse(result.stdout);
    const findings = report.findings.filter(({ id }) => id === findingId);
    return { ...report, status: result.status, findings };
  }

  it('reports and fixes the exact Whisk-style Jest option', () => {
    const config = writeFile(projectDir, whiskPath, whiskConfig);
    const { status, findings } = audit('--fail-on', 'warn');
    expect(status).toBe(1);
    expect(findings).toHaveLength(1);
    expect(findings).toMatchSnapshot('JSON finding');
    expect(run().stdout.replaceAll(projectDir, '<projectDir>')).toMatchSnapshot(
      'human report',
    );

    const edit = {
      path: whiskPath,
      line: 3,
      from: `'${oldEnvironment}'`,
      to: `'${replacement}'`,
    };
    const dryRun = audit('--fix', '--dry-run', '--fail-on', 'warn');
    expect(dryRun.status).toBe(1);
    expect(dryRun.fixes).toEqual({
      dryRun: true,
      applied: [expect.objectContaining(edit)],
      skipped: [],
    });
    expect(readFileSync(config, 'utf8')).toBe(whiskConfig);

    const fixed = audit('--fix', '--fail-on', 'warn');
    expect(fixed.status).toBe(0);
    expect(fixed.findings).toEqual([]);
    expect(fixed.fixes.applied).toEqual([expect.objectContaining(edit)]);
    expect(readFileSync(config, 'utf8')).toBe(
      whiskConfig.replace(oldEnvironment, replacement),
    );
    expect(audit('--fix').fixes).toEqual({
      dryRun: false,
      applied: [],
      skipped: [],
    });
  });

  it.each([
    [
      'jest.config.cjs',
      'module.exports = { "testEnvironment": "jest-environment-jsdom" };\n',
    ],
    [
      'config/jest.config.mts',
      `import type { Config } from 'jest';
const config = { testEnvironment: 'jest-environment-jsdom' } satisfies Config;
export default config;
`,
    ],
    [
      'jest.config.json',
      '{"testEnvironment":"jest-environment-jsdom", "other":"jsdom"}\n',
    ],
    [
      'package.json',
      '{"jest":{"testEnvironment":"jest-environment-jsdom"},"other":{"testEnvironment":"jsdom"}}\n',
    ],
  ])('migrates %s without changing the surrounding text', (file, source) => {
    const config = writeFile(projectDir, file, source);

    expect(audit('--fix').fixes.applied).toHaveLength(1);
    expect(readFileSync(config, 'utf8')).toBe(
      source.replace('jest-environment-jsdom', replacement),
    );
  });

  it('limits edits to the exported config and its inline projects', () => {
    const source = `const example = { testEnvironment: 'jsdom' };
export default {
  environmentOptions: { testEnvironment: 'jsdom' },
  projects: [
    { displayName: 'dom', testEnvironment: 'jsdom' },
    { displayName: 'node', testEnvironment: 'node' },
  ],
};
`;
    const config = writeFile(projectDir, whiskPath, source);
    writeFile(
      projectDir,
      'src/components/example/other-config.js',
      'export default { testEnvironment: "jsdom" };',
    );
    const fixed = audit('--fix');
    expect(fixed.fixes.applied).toHaveLength(1);
    expect(readFileSync(config, 'utf8')).toBe(
      source.replace(
        `displayName: 'dom', testEnvironment: '${oldEnvironment}'`,
        `displayName: 'dom', testEnvironment: '${replacement}'`,
      ),
    );
  });

  it('does not advertise an edit when the config path is a symlink', () => {
    const target = writeFile(projectDir, 'config/shared.js', whiskConfig);
    symlinkSync(target, join(projectDir, whiskPath), 'file');
    const result = audit('--fix');

    expect(result.findings).toHaveLength(1);
    expect(result.fixes).toEqual({
      dryRun: false,
      applied: [],
      skipped: [],
    });
    expect(readFileSync(target, 'utf8')).toBe(whiskConfig);
  });
});
