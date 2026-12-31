/**
 * @file Exercise Storybook 11 annotation detection and exact source edits.
 */

import { parseStoryModule } from '../lib/story-ast.js';
import { auditStorybook11Parameters } from './storybook-11-parameters.js';

const prefix = 'storybook-11-';

function inspect(source, { kind = 'story', canFix = () => true } = {}) {
  const filePath =
    kind === 'story' ? 'src/button.stories.tsx' : 'config/' + kind + '.js';
  const { ast } = parseStoryModule(source, filePath, { tokens: true });
  return auditStorybook11Parameters({ ast, source, filePath, kind, canFix });
}

function applyEdit(source, edit) {
  expect(source.slice(edit.start, edit.end)).toBe(edit.original);
  return (
    source.slice(0, edit.start) + edit.replacement + source.slice(edit.end)
  );
}

describe('Storybook 11 annotation checks', () => {
  it.each([
    [
      'story',
      'export const Primary = () => null;\nPrimary.story = { name: "A" };',
      'csf-story-annotation',
      'migrate csf-2-to-3',
    ],
    [
      'story',
      'export default { argTypes: { label: { defaultValue: "Hi" } } };',
      'argtypes-default-value',
      'args',
    ],
    [
      'preview',
      'export const globalTypes = { theme: { defaultValue: "light" } };',
      'globaltypes-default-value',
      'initialGlobals',
    ],
    [
      'preview',
      'export default { viewport: { defaultViewport: "small" } };',
      'default-viewport',
      'initialGlobals.viewport.value',
    ],
    [
      'preview',
      'export const parameters = { options: { storySort: { order: [] } } };',
      'story-sort',
      'storySorts',
    ],
    [
      'story',
      'export default { parameters: { componentSubtitle: "Text" } };',
      'component-subtitle',
      'docs.subtitle',
    ],
    [
      'main',
      'export default { features: { changeDetection: false } };',
      'feature-flag',
      'changeDetection',
    ],
  ])('reports %s %s with actionable advice', (kind, source, id, advice) => {
    const [finding] = inspect('\n' + source, { kind });
    expect(finding).toMatchObject({
      id: prefix + id,
      line: id === 'csf-story-annotation' ? 3 : 2,
      message: expect.stringContaining(advice),
    });
  });

  it.each([
    'export default { argTypes: { label: { defaultValue: "custom" } } };',
    'export default { globalTypes: { theme: { defaultValue: "custom" } } };',
    'export default { parameters: null, argTypes: { label: { defaultValue: "custom" } } };',
  ])('leaves legacy preview parameter data alone in %s', (source) => {
    expect(inspect(source, { kind: 'preview' })).toEqual([]);
  });

  it('checks annotation fields next to a plain default parameters object', () => {
    const source = [
      'const parameters = {};',
      'export default { parameters, argTypes: { label: { defaultValue: "old" } },',
      '  globalTypes: { theme: { defaultValue: "light" } } };',
    ].join('\n');

    const findings = inspect(source, { kind: 'preview' });
    expect(findings.map(({ id }) => id)).toEqual([
      prefix + 'argtypes-default-value',
      prefix + 'globaltypes-default-value',
    ]);
    expect(findings[0].fix).toBeDefined();
  });

  it('reads a named CSF2 export alias and noncomputed story properties', () => {
    const source = [
      'const Local = () => null;',
      'export { Local as Primary };',
      'Local["story"] = { name: "Primary" };',
      'Local.argTypes = { label: { defaultValue: "A", control: "text" } };',
      'const cache = {};',
      'cache.story = { untouched: true };',
    ].join('\n');

    const findings = inspect(source);
    expect(findings.map(({ id, line }) => [id, line])).toEqual([
      [prefix + 'csf-story-annotation', 3],
      [prefix + 'argtypes-default-value', 4],
    ]);
    const edited = applyEdit(source, findings[1].fix);
    expect(edited).toContain('control: "text"');
    expect(inspect(edited).map(({ id }) => id)).toEqual([
      prefix + 'csf-story-annotation',
    ]);
  });

  it('supports all specified flags in an exported config callback', () => {
    const source = [
      'export const extendConfig = (config) => ({ ...config, features: {',
      '  argTypeTargetsV7: false,',
      '  disallowImplicitActionsInRenderV8: true,',
      '  "legacyDecoratorFileOrder": false,',
      '  changeDetection: true,',
      '  other: true,',
      '} });',
    ].join('\n');

    const findings = inspect(source, { kind: 'main' });
    expect(findings.map(({ id, line }) => [id, line])).toEqual(
      [2, 3, 4, 5].map((line) => [prefix + 'feature-flag', line]),
    );
    expect(findings.every(({ fix }) => !fix)).toBe(true);
  });

  it('resolves a local default export alias and removes only the deprecated argType field', () => {
    const source = [
      'const meta = { argTypes: { label: {',
      '  table: { defaultValue: { summary: "still documented" } },',
      '  defaultValue: "old",',
      '} }, args: { label: "current" } };',
      'export default meta;',
    ].join('\n');
    const [finding] = inspect(source);
    const edited = applyEdit(source, finding.fix);

    expect(edited).toContain('defaultValue: { summary: "still documented" }');
    expect(edited).toContain('args: { label: "current" }');
    expect(inspect(edited)).toEqual([]);
  });

  it.each(['\n', '\r\n'])(
    'removes a standalone defaultValue line including its indentation and %j',
    (newline) => {
      const before = 'export default { argTypes: { label: {';
      const after = '    control: "text",';
      const close = '} } };';
      const source = [before, '    defaultValue: "old",  ', after, close].join(
        newline,
      );

      expect(applyEdit(source, inspect(source)[0].fix)).toBe(
        [before, after, close].join(newline),
      );
    },
  );

  it('keeps the other property when defaultValue shares its line', () => {
    const source = [
      'export default { argTypes: { label: {',
      '  defaultValue: "old", control: "text",',
      '} } };',
    ].join('\n');

    expect(applyEdit(source, inspect(source)[0].fix)).toBe(
      source.replace('defaultValue: "old",', ''),
    );
  });

  it('handles a final arg type without a trailing comma', () => {
    const source =
      'export default { argTypes: { name: { control: "text", defaultValue: -1 } } };';
    const edited = applyEdit(source, inspect(source)[0].fix);

    expect(edited).toBe(
      'export default { argTypes: { name: { control: "text" } } };',
    );
    expect(inspect(edited)).toEqual([]);
  });

  it('moves a single subtitle and preserves its source expression exactly', () => {
    const source =
      'export const parameters = { "componentSubtitle": ("Text"), options: {} };';
    const [finding] = inspect(source, { kind: 'preview' });
    const edited = applyEdit(source, finding.fix);

    expect(edited).toContain('docs: { subtitle: ("Text") }, options: {}');
    expect(inspect(edited, { kind: 'preview' })).toEqual([]);
  });

  it.each([
    'export default { argTypes: { one: { defaultValue: "A" }, two: { defaultValue: "B" } } };',
    'export default { argTypes: { label: { defaultValue: setup() } } };',
    'export default { argTypes: { label: { ...common, defaultValue: "A" } } };',
    'const shared = { defaultValue: "A" }; log(shared); export default { argTypes: { label: shared } };',
    'export default { argTypes: { label: { defaultValue: /* preserve */ "A" } } };',
    'export default { parameters: { docs: {}, componentSubtitle: "A" } };',
    'export default { parameters: { ...common, componentSubtitle: "A" } };',
    'export const Primary = { parameters: { componentSubtitle: "A" } };',
    'const shared = { componentSubtitle: "A" }; log(shared); export default { parameters: shared };',
  ])(
    'reports %s without offering an ambiguous or behavioral rewrite',
    (source) => {
      const findings = inspect(source);

      expect(findings.length).toBeGreaterThan(0);
      expect(findings.every(({ fix }) => !fix)).toBe(true);
    },
  );

  it('does not offer edits outside the audit fix scope', () => {
    const source = 'export default { parameters: { componentSubtitle: "A" } };';
    const [finding] = inspect(source, { canFix: () => false });

    expect(finding.id).toBe(prefix + 'component-subtitle');
    expect(finding.fix).toBeUndefined();
  });

  it('does not flag retained or unrelated settings', () => {
    const source = [
      'const unrelated = { argTypes: { text: { defaultValue: "unrelated" } } };',
      'export const Primary = {',
      '  argTypes: { label: { table: { defaultValue: { summary: "A" } } } },',
      '  parameters: { docs: { subtitle: "A" }, options: { storySort: {} } },',
      '};',
    ].join('\n');

    expect(inspect(source)).toEqual([]);
  });
});
