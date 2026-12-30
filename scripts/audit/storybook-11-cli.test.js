/**
 * @file CLI regressions for Storybook 11 findings and safe rewrites.
 */

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import core from '../../package.json' with { type: 'json' };
import { makeTempProject, removeTempProject, writeFile } from './test-utils.js';

const auditScript = join(process.cwd(), 'scripts/audit.js');
const componentRoot = 'src/components/readiness';
const argTypesPath = `${componentRoot}/arg-types.stories.js`;
const previewPath = 'config/emulsify-core/storybook/preview.js';
const mainPath = 'config/emulsify-core/storybook/main.js';
const prefix = 'storybook-11-';

const argTypesSource = [
  'export default {',
  '  argTypes: { label: { defaultValue: "Button", control: "text" } },',
  '};',
  '',
].join('\n');
const previewSource = [
  'export const parameters = {',
  '  componentSubtitle: "Migrating Storybook",',
  '  options: { storySort: { order: ["Intro"] } },',
  '  viewport: { defaultViewport: "mobile1" },',
  '};',
  'export const globalTypes = { theme: { defaultValue: "light" } };',
  'export const overrideParams = { layout: "centered" };',
  '',
].join('\n');

const stories = {
  'csf.stories.js':
    'export const Old = () => null;\nOld.story = { name: "Old" };',
  'arg-types.stories.js': argTypesSource,
  'context.stories.js': [
    'export const Primary = {',
    '  render: (args, context) => [context.argTypes, context.kind, context.story],',
    '};',
  ].join('\n'),
  'links.stories.jsx': [
    'import { LinkTo, linkTo } from "@storybook/addon-links";',
    'export const Primary = { render: () => <LinkTo kind="Card" story="Basic" /> };',
    'export const Secondary = { play: () => linkTo({ kind: "Card", story: "Basic" }) };',
  ].join('\n'),
  'themes.stories.js':
    'import { useThemeParameters } from "@storybook/addon-themes";',
  'globals.stories.js': 'import { global } from "@storybook/global";',
  'flow-pragma.stories.js': '// @flow\nexport const Primary = {};',
  'flow-syntax.stories.jsx':
    'type Label = {| +text: string |};\nexport const Primary = {};',
  'testing.stories.js': [
    'import { screen } from "@testing-library/dom";',
    'import "@testing-library/jest-dom";',
    'export const Primary = { play: () => screen.debug() };',
  ].join('\n'),
  ...Object.fromEntries(
    ['protanomaly', 'deuteranomaly', 'tritanomaly'].map((vision) => [
      `vision-${vision}.stories.js`,
      `export const Primary = { globals: { vision: '${vision}' } };`,
    ]),
  ),
};

function audit(projectDir, ...flags) {
  const result = spawnSync(
    process.execPath,
    [auditScript, '--root', projectDir, '--json', ...flags],
    { encoding: 'utf8' },
  );
  expect(result.error).toBeUndefined();
  expect(result.stderr).toBe('');
  return { status: result.status, ...JSON.parse(result.stdout) };
}

function snapshotReport(report) {
  return { ...report, tool: { ...report.tool, version: '<core-version>' } };
}

describe('Storybook 11 readiness CLI', () => {
  let projectDir;

  beforeEach(() => {
    projectDir = makeTempProject();
    writeFile(
      projectDir,
      'project.emulsify.json',
      '{"project":{"platform":"none"}}',
    );
    for (const [name, source] of Object.entries(stories)) {
      writeFile(projectDir, `${componentRoot}/${name}`, source);
    }
    writeFile(projectDir, previewPath, previewSource);
    writeFile(
      projectDir,
      mainPath,
      [
        'export default { features: {',
        '  argTypeTargetsV7: false,',
        '  disallowImplicitActionsInRenderV8: false,',
        '  legacyDecoratorFileOrder: true,',
        '  changeDetection: false,',
        '} };',
      ].join('\n'),
    );
    writeFile(
      projectDir,
      'package.json',
      JSON.stringify(
        {
          name: 'storybook-readiness-fixture',
          scripts: { storybook: 'storybook dev --no-open' },
          devDependencies: {
            '@storybook/test-runner': '^0.24.0',
            '@testing-library/jest-dom': '^6.0.0',
          },
        },
        null,
        2,
      ),
    );
  });

  afterEach(() => removeTempProject(projectDir));

  it('reports preview storySort without any CLI flags', () => {
    const result = spawnSync(process.execPath, [auditScript], {
      cwd: projectDir,
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('[warn] storybook-11-story-sort');
    expect(result.stdout).toContain(previewPath + ':3');
  });

  it('reports all readiness findings by default and accepts the compatibility flag', () => {
    const report = audit(projectDir);
    expect(report.status).toBe(0);
    expect(
      report.findings.filter(({ id }) => id === 'storybook-11-no-open'),
    ).toMatchObject([
      {
        id: 'storybook-11-no-open',
        line: 4,
        path: 'package.json',
        severity: 'warn',
      },
    ]);
    expect(report.findings).toContainEqual(
      expect.objectContaining({
        id: 'storybook-version-mismatch',
        severity: 'error',
        line: 7,
      }),
    );
    expect(audit(projectDir, '--fail-on', 'error')).toEqual({
      ...report,
      status: 1,
    });
    expect(audit(projectDir, '--fail-on', 'warn')).toEqual({
      ...report,
      status: 1,
    });
    expect(audit(projectDir, '--storybook-11')).toEqual(report);
    const readiness = report.findings.filter(({ id }) => id.startsWith(prefix));
    expect(
      readiness.every(
        ({ severity, path, line }) =>
          severity === 'warn' &&
          typeof path === 'string' &&
          Number.isInteger(line) &&
          line > 0,
      ),
    ).toBe(true);
    expect([...new Set(readiness.map(({ id }) => id))].sort()).toEqual([
      'storybook-11-argtypes-default-value',
      'storybook-11-component-subtitle',
      'storybook-11-csf-story-annotation',
      'storybook-11-default-viewport',
      'storybook-11-feature-flag',
      'storybook-11-flow',
      'storybook-11-global-import',
      'storybook-11-globaltypes-default-value',
      'storybook-11-legacy-context',
      'storybook-11-legacy-links',
      'storybook-11-no-open',
      'storybook-11-story-sort',
      'storybook-11-test-runner',
      'storybook-11-testing-library-dependency',
      'storybook-11-theme-parameters',
      'storybook-11-vision-simulation',
    ]);
    expect(snapshotReport(report)).toMatchSnapshot();
  });

  it('fixes only release packages in a project with retired and independent addons', () => {
    const { storybook } = core.dependencies;
    const devDependencies = {
      '@storybook/addon-docs': '10.6.5',
      '@storybook/addon-viewport': '8.6.14',
      '@storybook/storybook-deployer': '2.8.16',
      '@storybook/icons': '^1.4.0',
      '@storybook/addon-designs': '13.0.0',
      '@storybook/addon-coverage': 'latest',
      '@storybook/addon-styling-webpack': '^2.0.0',
      '@storybook/unknown-addon': 'workspace:*',
    };
    const file = writeFile(
      projectDir,
      'package.json',
      JSON.stringify({ devDependencies }),
    );
    const versionFindings = (report) =>
      report.findings.filter(({ id }) => id === 'storybook-version-mismatch');
    const preview = audit(projectDir, '--fix', '--dry-run');
    expect(versionFindings(preview)).toMatchObject([
      {
        id: 'storybook-version-mismatch',
        message: expect.stringContaining('@storybook/addon-docs'),
      },
      {
        id: 'storybook-version-mismatch',
        message: expect.stringContaining('storybook/viewport'),
      },
    ]);
    const report = audit(projectDir, '--fix');
    expect(report.status).toBe(0);
    expect(versionFindings(report)).toEqual([versionFindings(preview)[1]]);
    expect(report.fixes.applied).toHaveLength(3);
    expect(report.fixes.applied).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'package.json',
          from: '"10.6.5"',
          to: JSON.stringify(storybook),
        }),
        expect.objectContaining({ path: argTypesPath }),
        expect.objectContaining({ path: previewPath }),
      ]),
    );
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      devDependencies: {
        ...devDependencies,
        '@storybook/addon-docs': storybook,
      },
    });
    expect(audit(projectDir, '--fix').fixes.applied).toEqual([]);
  });

  it('prints one lockfile reminder after fixing package constraints', () => {
    writeFile(
      projectDir,
      'package.json',
      JSON.stringify({
        scripts: { storybook: 'storybook dev --no-open' },
        engines: { node: '>=22' },
        devDependencies: {
          '@storybook/addon-docs': '10.6.5',
          typescript: '^7.0.0',
        },
      }),
    );
    const runFix = () =>
      spawnSync(
        process.execPath,
        [auditScript, '--root', projectDir, '--fix', '--fail-on', 'error'],
        { encoding: 'utf8' },
      );
    const result = runFix();
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('Applied 6 fix(es)');
    expect(
      result.stdout.match(/Regenerate the lockfile with npm install/g),
    ).toHaveLength(1);
    expect(runFix().stdout).not.toContain('Regenerate the lockfile');
  });

  it.each(['dom-helpers.js', 'dom-helpers.test.js'])(
    'finds undeclared Testing Library imports in project source (%s)',
    (name) => {
      const path = `${componentRoot}/${name}`;
      writeFile(
        projectDir,
        path,
        'import { screen } from "@testing-library/dom";',
      );
      expect(audit(projectDir).findings).toContainEqual(
        expect.objectContaining({
          id: 'storybook-11-testing-library-dependency',
          path,
          line: 1,
        }),
      );
    },
  );

  it('previews and applies script and source edits by default', () => {
    const argTypesFile = join(projectDir, argTypesPath);
    const previewFile = join(projectDir, previewPath);
    const packageFile = join(projectDir, 'package.json');
    const scriptEdit = {
      path: 'package.json',
      line: 4,
      from: '"storybook dev --no-open"',
      to: '"storybook dev"',
    };
    const edits = [
      scriptEdit,
      expect.objectContaining({ path: argTypesPath }),
      expect.objectContaining({ path: previewPath }),
    ];
    const dryRun = audit(projectDir, '--fix', '--dry-run');
    expect(audit(projectDir, '--storybook-11', '--fix', '--dry-run')).toEqual(
      dryRun,
    );
    expect(dryRun.fixes.applied).toHaveLength(3);
    expect(readFileSync(packageFile, 'utf8')).toContain('--no-open');
    expect(dryRun.fixes.applied).toEqual(expect.arrayContaining(edits));
    expect(dryRun.fixes.skipped).toEqual([]);
    expect(readFileSync(argTypesFile, 'utf8')).toBe(argTypesSource);
    expect(readFileSync(previewFile, 'utf8')).toBe(previewSource);

    const fixed = audit(projectDir, '--fix');
    expect(fixed.fixes.applied).toEqual(dryRun.fixes.applied);
    expect(fixed.findings.map(({ id }) => id)).not.toContain(
      'storybook-11-no-open',
    );
    const manifest = JSON.parse(readFileSync(packageFile, 'utf8'));
    expect(manifest.scripts.storybook).toBe('storybook dev');
    expect(manifest.devDependencies['@storybook/test-runner']).toBe('^0.24.0');
    expect(fixed.findings.map(({ id }) => id)).not.toContain(
      'storybook-11-argtypes-default-value',
    );
    expect(fixed.findings.map(({ id }) => id)).not.toContain(
      'storybook-11-component-subtitle',
    );
    expect(readFileSync(argTypesFile, 'utf8')).not.toContain('defaultValue');
    expect(readFileSync(previewFile, 'utf8')).toContain(
      'subtitle: "Migrating Storybook"',
    );
    expect(readFileSync(previewFile, 'utf8')).toContain('storySort');
    expect(readFileSync(previewFile, 'utf8')).toContain('defaultViewport');
  });
});
