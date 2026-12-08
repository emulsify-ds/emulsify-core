/**
 * @file Combined audit CLI coverage for ignored Storybook overrides and fixes.
 */

import { spawnSync } from 'node:child_process';
import { readFileSync, symlinkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempProject, removeTempProject, writeFile } from './test-utils.js';

const auditScript = join(process.cwd(), 'scripts/audit.js');
const previewPath = 'config/emulsify-core/storybook/preview.js';
const mainPath = 'config/emulsify-core/storybook/main.js';
const findingId = 'ignored-storybook-override-export';

describe('audit CLI Storybook override fixes', () => {
  let projectDir;

  beforeEach(() => {
    projectDir = makeTempProject();
    // Exercise the usual source-root policy where project overrides live
    // outside the component source roots.
    writeFile(projectDir, 'src/components/example/example.js', '');
  });

  afterEach(() => {
    removeTempProject(projectDir);
  });

  const audit = (...flags) => {
    const result = spawnSync(
      process.execPath,
      [auditScript, '--root', projectDir, '--json', ...flags],
      { encoding: 'utf8' },
    );
    expect(result.error).toBeUndefined();
    expect(result.stderr).toBe('');
    const report = JSON.parse(result.stdout);
    const findings = report.findings.filter(({ id }) => id === findingId);
    return { status: result.status, ...report, findings };
  };

  it('reports both legacy exports and only applies the exact edits on request', () => {
    const previewSource = [
      '// overrideParams was the old export name.',
      'export const overrideParams = { layout: "fullscreen" };',
      '',
    ].join('\n');
    const mainSource = 'export const configOverrides = { features: {} };\n';
    const previewFile = writeFile(projectDir, previewPath, previewSource);
    const mainFile = writeFile(projectDir, mainPath, mainSource);

    const report = audit('--fail-on', 'warn');
    expect(report.status).toBe(1);
    expect(report.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: findingId,
          path: previewPath,
          line: 2,
          severity: 'warn',
          message: expect.stringMatching(
            /overrideParams.*take effect.*review/i,
          ),
        }),
        expect.objectContaining({
          id: findingId,
          path: mainPath,
          line: 1,
          severity: 'warn',
          message: expect.stringMatching(
            /configOverrides.*take effect.*review/i,
          ),
        }),
      ]),
    );
    expect(report.findings).toHaveLength(2);

    const edits = [
      expect.objectContaining({
        path: previewPath,
        from: 'overrideParams',
        to: 'parameters',
      }),
      expect.objectContaining({
        path: mainPath,
        from: 'const configOverrides =',
        to: 'default',
      }),
    ];
    const dryRun = audit('--fix', '--dry-run');
    expect(dryRun.fixes).toEqual({
      dryRun: true,
      applied: expect.arrayContaining(edits),
      skipped: [],
    });
    expect(dryRun.fixes.applied).toHaveLength(2);
    expect(readFileSync(previewFile, 'utf8')).toBe(previewSource);
    expect(readFileSync(mainFile, 'utf8')).toBe(mainSource);

    const fixed = audit('--fix');
    expect(fixed.fixes).toEqual({
      dryRun: false,
      applied: expect.arrayContaining(edits),
      skipped: [],
    });
    expect(fixed.fixes.applied).toHaveLength(2);
    expect(readFileSync(previewFile, 'utf8')).toBe(
      '// overrideParams was the old export name.\nexport const parameters = { layout: "fullscreen" };\n',
    );
    expect(readFileSync(mainFile, 'utf8')).toBe(
      'export default { features: {} };\n',
    );
    expect(audit().findings).toEqual([]);
  });

  it('leaves declarations with repeated references or conflicting exports alone', () => {
    const previewSource = [
      'export const overrideParams = { layout: "fullscreen" };',
      'export const parameters = { layout: "centered" };',
      '',
    ].join('\n');
    const mainSource = [
      'const configOverrides = { features: {} };',
      'export { configOverrides };',
      '',
    ].join('\n');
    const previewFile = writeFile(projectDir, previewPath, previewSource);
    const mainFile = writeFile(projectDir, mainPath, mainSource);

    const { findings, fixes } = audit('--fix');
    expect(findings).toHaveLength(2);
    expect(fixes).toEqual({ dryRun: false, applied: [], skipped: [] });
    expect(readFileSync(previewFile, 'utf8')).toBe(previewSource);
    expect(readFileSync(mainFile, 'utf8')).toBe(mainSource);
  });

  it('preserves comments and grouping and leaves supported overrides quiet', () => {
    writeFile(
      projectDir,
      previewPath,
      'export default { layout: "centered" };',
    );
    const mainFile = writeFile(
      projectDir,
      mainPath,
      [
        'export /* keep */ const /* first */ configOverrides /* second */ = ({ features: {} });',
        'export function extendConfig(config) { return config; }',
        '',
      ].join('\n'),
    );

    const { findings, fixes } = audit('--fix');
    expect(findings).toEqual([]);
    expect(fixes.applied).toHaveLength(1);
    expect(readFileSync(mainFile, 'utf8')).toBe(
      [
        'export /* keep */ default /* first */  /* second */  ({ features: {} });',
        'export function extendConfig(config) { return config; }',
        '',
      ].join('\n'),
    );
    expect(audit().findings).toEqual([]);
  });

  it.each([
    'export const configOverrides = function Named() {};',
    'export const configOverrides = class Named {};',
    'export const configOverrides = function() {}();',
  ])('leaves unsafe default-export syntax unchanged: %s', (source) => {
    const mainFile = writeFile(projectDir, mainPath, source);

    const { findings, fixes } = audit('--fix');
    expect(findings).toHaveLength(1);
    expect(fixes).toEqual({ dryRun: false, applied: [], skipped: [] });
    expect(readFileSync(mainFile, 'utf8')).toBe(source);
  });

  it.each([
    ['decorators', '[(Story) => Story()]'],
    ['loaders', '[() => ({ value: 1 })]'],
    ['beforeEach', '() => {}'],
    ['beforeAll', '() => {}'],
    ['globalTypes', '{ theme: { description: "Theme" } }'],
    ['initialGlobals', '{ theme: "dark" }'],
    ['args', '{ title: "Preview" }'],
    ['argTypes', '{ title: { control: "text" } }'],
    ['argTypesEnhancers', '[(context) => context.argTypes]'],
    ['tags', '["preview"]'],
  ])('accepts the named %s annotation on its own', (name, value) => {
    writeFile(projectDir, previewPath, `export const ${name} = ${value};`);

    expect(audit().findings).toEqual([]);
  });

  it('accepts a default annotations object', () => {
    writeFile(
      projectDir,
      previewPath,
      'export default { decorators: [(Story) => Story()], initialGlobals: { theme: "dark" } };',
    );

    expect(audit().findings).toEqual([]);
  });

  it('keeps a safe legacy fix available alongside named annotations', () => {
    const previewFile = writeFile(
      projectDir,
      previewPath,
      [
        'export const initialGlobals = { theme: "dark" };',
        'export const overrideParams = { layout: "fullscreen" };',
      ].join('\n'),
    );

    const { findings, fixes } = audit('--fix');
    expect(findings).toEqual([]);
    expect(fixes.applied).toEqual([
      expect.objectContaining({
        path: previewPath,
        from: 'overrideParams',
        to: 'parameters',
      }),
    ]);
    expect(readFileSync(previewFile, 'utf8')).toBe(
      [
        'export const initialGlobals = { theme: "dark" };',
        'export const parameters = { layout: "fullscreen" };',
      ].join('\n'),
    );
  });

  it('warns without a fix when both parameter exports accompany an annotation', () => {
    const source = [
      'export const initialGlobals = { theme: "dark" };',
      'export const overrideParams = { layout: "fullscreen" };',
      'export const parameters = { layout: "centered" };',
    ].join('\n');
    const previewFile = writeFile(projectDir, previewPath, source);

    const { findings, fixes } = audit('--fix');
    expect(findings).toEqual([
      expect.objectContaining({
        path: previewPath,
        line: 2,
        message: expect.stringContaining('overrideParams'),
      }),
    ]);
    expect(fixes).toEqual({ dryRun: false, applied: [], skipped: [] });
    expect(readFileSync(previewFile, 'utf8')).toBe(source);
  });

  it('reports unsupported exports without guessing a rewrite', () => {
    writeFile(projectDir, previewPath, 'export const annotations = {};');
    writeFile(
      projectDir,
      mainPath,
      'export function extendConfig(config) { return config; }',
    );

    const { findings, fixes } = audit('--fix');
    expect(findings).toEqual([
      expect.objectContaining({
        path: previewPath,
        line: 1,
        severity: 'warn',
        message: expect.stringContaining('annotations'),
      }),
    ]);
    expect(fixes).toEqual({ dryRun: false, applied: [], skipped: [] });
  });

  (process.platform === 'win32' ? it.skip : it)(
    'reports a legacy override without editing through an override symlink',
    () => {
      const source = 'export const overrideParams = { layout: "fullscreen" };';
      const targetFile = writeFile(
        projectDir,
        'src/components/example/preview.js',
        source,
      );
      const overrideFile = writeFile(projectDir, previewPath);
      unlinkSync(overrideFile);
      symlinkSync(targetFile, overrideFile);

      const { findings, fixes } = audit('--fix');
      expect(findings).toHaveLength(1);
      expect(fixes).toEqual({ dryRun: false, applied: [], skipped: [] });
      expect(readFileSync(targetFile, 'utf8')).toBe(source);
    },
  );
});
