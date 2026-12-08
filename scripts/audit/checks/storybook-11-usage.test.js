/**
 * @file Storybook 11 readiness findings for deprecated usage and dependencies.
 */

import { parse } from '@babel/parser';
import { parseStoryModule } from '../lib/story-ast.js';
import { auditStorybook11Usage } from './storybook-11-usage.js';

const filePath = '/theme/src/components/button/button.stories.jsx';

function audit(lines, options = {}) {
  const source = lines.join('\n');
  const ast = parseStoryModule(source, filePath)?.ast;
  return auditStorybook11Usage({ ast, filePath, kind: 'story', ...options });
}

function findingsAt(findings) {
  return findings.map(({ id, line }) => [id, line]);
}

it('reports reads of each removed context field, but leaves writes and unrelated reads alone', () => {
  const findings = audit([
    'export const Example = { render: (args, context) => {',
    '  context.story = args.name;',
    '  const structure = context.argTypes;',
    '  const title = context?.["kind"];',
    '  return [structure, title, context.story, another.kind];',
    '} };',
  ]);

  expect(findingsAt(findings)).toEqual([
    ['storybook-11-legacy-context', 3],
    ['storybook-11-legacy-context', 4],
    ['storybook-11-legacy-context', 5],
  ]);
  expect(findings[0].message).toContain('context.args');
  expect(findings[1].message).toContain('context.title');
  expect(findings[2].message).toContain('context.name');
});

it('recognizes destructuring and aliases in Storybook callbacks', () => {
  const findings = audit([
    'export const Example = {',
    '  async play({ argTypes }) { console.log(argTypes); },',
    '  render: (args, ctx) => ctx.kind,',
    '  decorators: [(Story, { story: storyName }) => Story({ storyName })],',
    '};',
  ]);
  expect(findingsAt(findings)).toEqual([
    ['storybook-11-legacy-context', 2],
    ['storybook-11-legacy-context', 3],
    ['storybook-11-legacy-context', 4],
  ]);
});

it('reports the deprecated JSX and named link arguments, not positional linkTo calls', () => {
  const findings = audit([
    'import StoryLink from "@storybook/addon-links/react";',
    'import { linkTo as go } from "@storybook/addon-links";',
    'const legacy = { kind: "Buttons", story: "Primary" };',
    'export const Example = () => <StoryLink {...legacy} />;',
    'export const Other = () => <StoryLink kind="Buttons" story="Primary" />;',
    'const action = go(legacy);',
    'const valid = go(legacy.kind, legacy.story);',
    'const modern = <StoryLink title="Buttons" name="Primary" />;',
  ]);
  expect(findingsAt(findings)).toEqual([
    ['storybook-11-legacy-links', 4],
    ['storybook-11-legacy-links', 5],
    ['storybook-11-legacy-links', 6],
  ]);
  expect(findings[0].message).toContain('title');
  expect(findings[2].message).toContain('linkTo(title, name)');
});

it('ignores explicitly unrelated components and helpers with the same names', () => {
  expect(
    audit([
      'import { LinkTo, linkTo, useThemeParameters } from "./local";',
      'const unrelated = linkTo({ kind: "local", story: "local" });',
      'export const Local = () => <LinkTo kind="local" story="local" />;',
      'export const theme = useThemeParameters();',
    ]),
  ).toEqual([]);
});

it('reports useThemeParameters imports from the Storybook themes addon', () => {
  const findings = audit(
    [
      'import { useThemeParameters as readTheme } from "@storybook/addon-themes";',
      'const { useThemeParameters } = require("@storybook/addon-themes");',
    ],
    { kind: 'preview' },
  );
  expect(findingsAt(findings)).toEqual([
    ['storybook-11-theme-parameters', 1],
    ['storybook-11-theme-parameters', 2],
  ]);
  expect(findings[0].message).toContain('context.parameters.themes');
});

it('reports the three removed vision simulations in Storybook settings', () => {
  const findings = audit(
    [
      'export default {',
      '  initialGlobals: { vision: "protanomaly" },',
      '  globalTypes: { vision: { toolbar: { items: [',
      '    { value: "deuteranomaly" },',
      '    "tritanomaly",',
      '    "protanopia",',
      '  ] } } },',
      '};',
      'const caption = "tritanomaly";',
    ],
    { kind: 'preview' },
  );
  expect(findingsAt(findings)).toEqual([
    ['storybook-11-vision-simulation', 2],
    ['storybook-11-vision-simulation', 4],
    ['storybook-11-vision-simulation', 5],
  ]);
});

it('reports declared and dynamic imports of the deprecated global ponyfill', () => {
  const findings = audit([
    'import { global } from "@storybook/global";',
    'export { global as legacyGlobal } from "@storybook/global";',
    'const lazy = () => import("@storybook/global");',
  ]);
  expect(findingsAt(findings)).toEqual([
    ['storybook-11-global-import', 1],
    ['storybook-11-global-import', 2],
    ['storybook-11-global-import', 3],
  ]);
  expect(findings[0].message).toContain('globalThis');
  expect(findings[0].message).toContain('deprecated');
});

it('checks Testing Library package roots against declared dependencies', () => {
  const findings = audit(
    [
      'import userEvent from "@testing-library/user-event";',
      'import "@testing-library/jest-dom/vitest";',
      'const dom = require("@testing-library/dom");',
      'const lazy = () => import("@testing-library/react/pure");',
      'import { expect } from "storybook/test";',
    ],
    {
      packageNames: new Set([
        '@testing-library/user-event',
        '@testing-library/dom',
      ]),
    },
  );
  expect(findingsAt(findings)).toEqual([
    ['storybook-11-testing-library-dependency', 2],
    ['storybook-11-testing-library-dependency', 4],
  ]);
  expect(findings[0].message).toContain('@testing-library/jest-dom');
  expect(findings[1].message).toContain('@testing-library/react');
});

it('checks only undeclared Testing Library imports in other project source', () => {
  const findings = audit(
    [
      'import "@testing-library/react";',
      'import { global } from "@storybook/global";',
      'const title = context.kind;',
    ],
    { kind: 'code', packageNames: new Set() },
  );
  expect(findingsAt(findings)).toEqual([
    ['storybook-11-testing-library-dependency', 1],
  ]);
});

it('does not infer undeclared dependencies from an unreadable package manifest', () => {
  expect(audit(['import "@testing-library/jest-dom";'])).toEqual([]);
});

it('finds a Flow pragma at the actual line and ignores similar words', () => {
  expect(
    findingsAt(
      audit([
        '// @flowing is unrelated',
        '/**',
        ' * @flow strict',
        ' */',
        'export const Example = {};',
      ]),
    ),
  ).toEqual([['storybook-11-flow', 3]]);
  expect(audit(['// @noflow', 'const marker = "@flow";'])).toEqual([]);
  expect(audit(['// @flow'], { kind: 'preview' })).toEqual([]);
});

it('finds Flow syntax without a pragma in a Flow-parsed story', () => {
  const source =
    'export const Story = {};\nexport type Props = { +label: string };';
  const flowAst = parse(source, {
    sourceType: 'module',
    plugins: ['jsx', ['flow', { all: true }]],
  });

  expect(findingsAt(audit([source], { ast: null, flowAst }))).toEqual([
    ['storybook-11-flow', 2],
  ]);
});

it('handles cyclic callback references and reports a reused declaration once', () => {
  const findings = audit([
    'const decorators = [decorators, (Story, { kind }) => Story({ kind })];',
    'export default { decorators };',
  ]);
  expect(findingsAt(findings)).toEqual([['storybook-11-legacy-context', 1]]);
});
