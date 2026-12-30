/** @file Project dependency pins, Node floor and script migration checks. */

import { readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import core from '../../../package.json' with { type: 'json' };
import { applyAuditFixes } from '../fix.js';
import {
  makeTempProject,
  removeTempProject,
  writeFile,
} from '../test-utils.js';
import { auditPackageVersions } from './package-versions.js';
import { auditStorybook11 } from './storybook-11.js';

// The CLI test exercises the installed map. Keep Storybook's native parser
// out of Jest's browser environment.
jest.mock('storybook/internal/common', () => ({
  versions: { '@storybook/addon-docs': '11.1.0', '@storybook/react': '11.1.0' },
}));

describe('auditPackageVersions', () => {
  let projectDir;
  const audit = () => auditPackageVersions({ projectDir });

  beforeEach(() => {
    projectDir = makeTempProject();
  });

  afterEach(() => {
    removeTempProject(projectDir);
  });

  it.each([
    ['addon-viewport', 'storybook/viewport'],
    ['addon-essentials', 'built in'],
    ['addon-interactions', 'built in'],
    ['addon-actions', 'storybook/actions'],
    ['addon-backgrounds', 'storybook/backgrounds'],
    ['addon-highlight', 'storybook/highlight'],
    ['addon-measure', 'built in'],
    ['addon-outline', 'built in'],
    ['addon-toolbars', 'built in'],
    ['experimental-addon-test', '@storybook/addon-vitest'],
    ['experimental-nextjs-vite', '@storybook/nextjs-vite'],
    ['preset-create-react-app', '@storybook/react-vite'],
    ['addon-controls', 'built in'],
    ['manager-api', 'storybook/manager-api'],
    ['preview-api', 'storybook/preview-api'],
    ['theming', 'storybook/theming'],
    ['blocks', '@storybook/addon-docs/blocks'],
    ['test', 'storybook/test'],
    ['test-runner', '@storybook/addon-vitest'],
  ])(
    'reports a manual migration for @storybook/%s even at the Core pin',
    (name, replacement) => {
      const retired = '@storybook/' + name;
      writeFile(
        projectDir,
        'package.json',
        JSON.stringify({
          dependencies: { [retired]: core.dependencies.storybook },
        }),
      );
      const findings = audit();
      expect(findings).toMatchObject([
        {
          id: 'storybook-version-mismatch',
          severity: 'error',
          message: expect.stringContaining(replacement),
        },
      ]);
      expect(findings[0].message).toContain(retired);
      expect(findings[0].fix).toBeUndefined();
    },
  );

  it('pins Storybook release packages and corrects an incompatible TypeScript range', () => {
    const { storybook, typescript } = core.dependencies;
    const before = [
      '{',
      '  "dependencies": { "storybook": "^' + storybook + '" },',
      '  "devDependencies": { "@storybook/addon-docs": "10.6.5", "other": "10.6.5" },',
      '  "peerDependencies": { "@storybook/react": "latest" },',
      '  "optionalDependencies": { "typescript": "^7.0.0" }',
      '}',
      '',
    ].join('\r\n');
    const file = writeFile(projectDir, 'package.json', before);
    const findings = audit();
    expect(
      findings.map(({ id, severity, line }) => [id, severity, line]),
    ).toEqual([
      ['storybook-version-mismatch', 'error', 2],
      ['storybook-version-mismatch', 'error', 3],
      ['storybook-version-mismatch', 'error', 4],
      ['typescript-version-mismatch', 'error', 5],
    ]);
    expect(findings[1].message).toContain('@storybook/addon-docs');
    expect(findings[1].message).toContain(storybook);
    expect(applyAuditFixes(findings, { projectDir }).applied).toHaveLength(4);
    expect(readFileSync(file, 'utf8')).toBe(
      before
        .replace('^' + storybook, storybook)
        .replace('10.6.5', storybook)
        .replace('latest', storybook)
        .replace('^7.0.0', typescript),
    );
    expect(audit()).toEqual([]);
  });

  it('accepts pinned Storybook and compatible TypeScript, but rejects wider ranges', () => {
    const { storybook, typescript } = core.dependencies;
    const write = (range) =>
      writeFile(
        projectDir,
        'package.json',
        JSON.stringify({
          devDependencies: {
            storybook,
            '@storybook/addon-docs': storybook,
            typescript: range,
          },
        }),
      );
    write(typescript);
    expect(audit()).toEqual([]);
    write('6.0.3');
    expect(audit()).toEqual([]);
    write('>=6.0.3');
    expect(audit()).toMatchObject([{ id: 'typescript-version-mismatch' }]);
  });

  it.each(['>=24', '^22 || >=26.13.0', '26', '*'])(
    'raises an engine range that allows unsupported Node versions (%s)',
    (node) => {
      const file = writeFile(
        projectDir,
        'package.json',
        JSON.stringify({ engines: { node, npm: '>=11' } }),
      );
      const findings = audit();
      expect(findings).toMatchObject([
        { id: 'node-engine-mismatch', severity: 'warn' },
      ]);
      expect(applyAuditFixes(findings, { projectDir }).applied).toHaveLength(1);
      expect(JSON.parse(readFileSync(file, 'utf8')).engines).toEqual({
        node: core.engines.node,
        npm: '>=11',
      });
      expect(audit()).toEqual([]);
    },
  );

  it.each(['>=26.13.0', '>=26.15.0 <27', '>=28', 'invalid'])(
    'does not lower or guess a Node range (%s)',
    (node) => {
      writeFile(
        projectDir,
        'package.json',
        JSON.stringify({ engines: { node } }),
      );
      expect(audit()).toEqual([]);
    },
  );

  it('reports --no-open once by default and once with Storybook 11 checks enabled', () => {
    writeFile(
      projectDir,
      'package.json',
      JSON.stringify({ scripts: { start: 'storybook dev --no-open' } }),
    );
    const context = {
      projectDir,
      sourceRoots: [],
      storyFiles: [],
      codeFiles: [],
      storybook11: true,
    };
    const expected = [
      {
        id: 'storybook-11-no-open',
        fix: expect.objectContaining({ replacement: '"storybook dev"' }),
      },
    ];
    expect(audit()).toMatchObject(expected);
    expect([
      ...auditPackageVersions(context),
      ...auditStorybook11(context),
    ]).toMatchObject(expected);
  });

  it('ignores missing and malformed manifests and does not add dependencies', () => {
    expect(audit()).toEqual([]);
    for (const source of [
      '{ broken',
      'null',
      '{}',
      '{"devDependencies":{"other":"latest"}}',
    ]) {
      writeFile(projectDir, 'package.json', source);
      expect(audit()).toEqual([]);
    }
  });

  it('reports changes without offering edits to a symlinked manifest', () => {
    const file = writeFile(
      projectDir,
      'manifest.json',
      JSON.stringify({
        engines: { node: '>=24' },
        scripts: { start: 'storybook dev --no-open' },
      }),
    );
    symlinkSync(file, join(projectDir, 'package.json'), 'file');
    const findings = audit();
    expect(findings).toHaveLength(2);
    expect(findings.every((finding) => !finding.fix)).toBe(true);
  });
});
