/**
 * @file CLI regressions for opt-in Storybook 11 findings and safe rewrites.
 */

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

  it('keeps default JSON and exit status at the base behavior', () => {
    const report = audit(projectDir);
    expect(report.status).toBe(0);
    expect(report.findings.every(({ id }) => !id.startsWith(prefix))).toBe(
      true,
    );
    expect(audit(projectDir, '--fail-on', 'warn')).toEqual({
      ...report,
      status: 1,
    });
    expect(snapshotReport(report)).toMatchSnapshot();
  });

  it('reports all opt-in findings in the existing schema with file and line', () => {
    const report = audit(projectDir, '--storybook-11', '--fail-on', 'warn');
    expect(report.status).toBe(1);
    expect(audit(projectDir, '--storybook-11').status).toBe(0);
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

  it.each(['dom-helpers.js', 'dom-helpers.test.js'])(
    'finds undeclared Testing Library imports in project source (%s)',
    (name) => {
      const path = `${componentRoot}/${name}`;
      writeFile(
        projectDir,
        path,
        'import { screen } from "@testing-library/dom";',
      );
      expect(audit(projectDir, '--storybook-11').findings).toContainEqual(
        expect.objectContaining({
          id: 'storybook-11-testing-library-dependency',
          path,
          line: 1,
        }),
      );
    },
  );

  it('offers two mechanical fixes only in opt-in mode', () => {
    const argTypesFile = join(projectDir, argTypesPath);
    const previewFile = join(projectDir, previewPath);
    expect(audit(projectDir, '--fix', '--dry-run').fixes.applied).toEqual([]);

    const edits = [
      expect.objectContaining({ path: argTypesPath }),
      expect.objectContaining({ path: previewPath }),
    ];
    const dryRun = audit(projectDir, '--storybook-11', '--fix', '--dry-run');
    expect(dryRun.fixes.applied).toHaveLength(2);
    expect(dryRun.fixes.applied).toEqual(expect.arrayContaining(edits));
    expect(dryRun.fixes.skipped).toEqual([]);
    expect(readFileSync(argTypesFile, 'utf8')).toBe(argTypesSource);
    expect(readFileSync(previewFile, 'utf8')).toBe(previewSource);

    const fixed = audit(projectDir, '--storybook-11', '--fix');
    expect(fixed.fixes.applied).toEqual(dryRun.fixes.applied);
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
