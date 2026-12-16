/** @jest-environment node */

import { once } from 'node:events';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';

const ruleName = 'emulsify/structure-skin';
const core = resolve(__dirname, '../..');
const fixture = 'src/components/callout';
const exampleStructure = `${fixture}/_frame-structure.scss`;
const exampleSkin = `${fixture}/_finish-skin.scss`;
const css = (declarations) =>
  `.callout {\n  ${declarations.join(';\n  ')};\n}\n`;
const options = {
  palettePatterns: ['^--pigment-'],
  rolePatterns: ['^--ink-'],
  structureColorProperties: ['^--ink-focus(?:-[a-z]+)?$'],
  importantExceptions: [
    {
      file: '**/src/base/_site-structure.scss',
      property: 'outline',
      selector: '^:focus-visible$',
    },
    {
      file: '**/src/base/_site-structure.scss',
      property: 'position',
      selector: '^\\.(?:screen-reader|assistive)$',
      value: 'absolute',
    },
  ],
};

let directory;
let worker;

// Stylelint uses native ESM for plugin and preset resolution. Reuse one native
// worker so repeated lint calls do not pay for loading Stylelint each time.
jest.setTimeout(20_000);

beforeAll(() => {
  const stylelintUrl = pathToFileURL(require.resolve('stylelint')).href;
  const workerSource = `
    import { parentPort } from 'node:worker_threads';
    import stylelint from ${JSON.stringify(stylelintUrl)};

    parentPort.on('message', async (options) => {
      const { results } = await stylelint.lint(options);
      parentPort.postMessage(results[0].warnings);
    });
  `;
  worker = new Worker(
    new URL('data:text/javascript,' + encodeURIComponent(workerSource)),
  );

  directory = mkdtempSync(join(tmpdir(), 'emulsify-structure-skin-'));
  for (const theme of ['standard', 'configured']) {
    const project = join(directory, theme);
    const modules = join(project, 'node_modules/@emulsify');
    const config = join(project, 'config/emulsify-core');
    const skin = join(project, 'src/skins/calm');
    mkdirSync(skin, { recursive: true });
    writeFileSync(join(project, 'project.emulsify.json'), '{}');
    writeFileSync(join(skin, 'skin.json'), JSON.stringify({ name: 'calm' }));
    mkdirSync(modules, { recursive: true });
    mkdirSync(config, { recursive: true });
    symlinkSync(core, join(modules, 'core'), 'junction');
    const overrides =
      theme === 'configured'
        ? ['structure', 'skin'].map((mode) => ({
            files: [`*-${mode}.scss`],
            rules: { [ruleName]: [mode, options] },
          }))
        : [];
    writeFileSync(
      join(config, 'stylelintrc.json'),
      JSON.stringify({
        extends: ['../../node_modules/@emulsify/core/config/.stylelintrc.json'],
        overrides,
      }),
    );
  }
});

afterAll(async () => {
  await worker.terminate();
  rmSync(directory, { recursive: true, force: true });
});

async function lint(file, source, theme = 'standard') {
  const cwd = join(directory, theme);
  const path = join(cwd, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, source);
  const response = once(worker, 'message');
  worker.postMessage({
    cwd,
    configFile: join(cwd, 'config/emulsify-core/stylelintrc.json'),
    files: [file],
  });
  const [warnings] = await response;
  return warnings.filter(
    ({ rule }) =>
      rule === ruleName || rule === '--report-descriptionless-disables',
  );
}

describe('the shipped structure and skin rule', () => {
  it('allows structural resets, neutral colours, borders and forced-colours adjustments', async () => {
    const warnings = await lint(
      exampleStructure,
      `
.callout {
  align-items: center;
  display: grid;
  color: CanvasText;
  background: transparent;
  background-image: none;
  border: var(--bw-callout, 1px) dashed currentColor;
  outline: max(1px, 0.125rem) var(--focus-style, solid) ButtonText;
  border-inline-color: CanvasText transparent;
  fill: currentColor;
  font: unset;
  text-decoration: none;

  @media (forced-colors: active) {
    border-radius: 0;
    text-decoration: underline;
    color: HighlightText;
  }
}
`,
    );
    expect(warnings).toEqual([]);
  });

  it('reports every design declaration in structure with a reason and docs link', async () => {
    const declarations = [
      'color: var(--copy)',
      'background-image: linear-gradient(green, plum)',
      'border: 2px solid var(--stroke)',
      'border-inline-end: 2px solid seagreen',
      'border-block-start-color: plum',
      'outline-color: var(--focus-paint)',
      'fill: var(--icon-paint)',
      'font: 1em monospace',
      'font-family: Georgia',
      'font-size: 2rem',
      'font-weight: 600',
      'line-height: 1.4',
      'letter-spacing: 0.01em',
      'text-transform: uppercase',
      'text-decoration-thickness: 2px',
      'box-shadow: 1px 2px currentColor',
      'text-shadow: 0 2px currentColor',
      'border-end-start-radius: 0.5rem',
      'filter: sepia(0.5)',
      'backdrop-filter: opacity(0.3)',
      '-webkit-mask-size: contain',
      'transition-property: transform',
      'animation-duration: 150ms',
    ];
    const warnings = await lint(
      'src/layout/composite/_grid-structure.scss',
      css(declarations),
    );
    expect(warnings).toHaveLength(declarations.length);
    expect(warnings.map(({ text }) => text)).toEqual(
      declarations.map(() =>
        expect.stringMatching(
          /Move the design declaration.*https:\/\/github\.com\/emulsify-ds\/emulsify-core\/.*#structure-and-skin-partials/u,
        ),
      ),
    );
  });

  it('allows design and spacing along with layout for decorative pseudo-elements', async () => {
    const warnings = await lint(
      exampleSkin,
      `
.callout {
  row-gap: 1rem;
  column-gap: 0.25rem;
  gap: 0.5rem;
  margin: 2rem;
  padding: 0.25rem;
  color: darkgreen;

  &:after,
  &::before {
    position: absolute;
    inset-block-end: 0;
    pointer-events: none;
    content: '';
    z-index: 2;

    @media (forced-colors: active) {
      display: none;
    }
  }
}
`,
    );
    expect(warnings).toEqual([]);
  });

  it('reports layout in skin even when some selectors target decorative pseudo-elements', async () => {
    const declarations = [
      'display: block',
      'position: relative',
      'inset-block-end: 0',
      'bottom: 0',
      'z-index: 2',
      'float: right',
      'order: 2',
      'flex-direction: row',
      'place-content: center',
      'grid-template-columns: auto',
      'overflow-y: auto',
      'contain: paint',
      'container-type: inline-size',
      'visibility: collapse',
      'content-visibility: auto',
      'pointer-events: none',
    ];
    const warnings = await lint(
      'src/layout/composite/_grid-skin.scss',
      `
.callout, .callout::after {
  ${declarations.join(';\n  ')};
}
.callout:has(.child::before) {
  display: none;
}
`,
    );
    expect(warnings).toHaveLength(declarations.length + 1);
    expect(warnings.map(({ text }) => text)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Move the layout declaration'),
      ]),
    );
  });

  it.each([
    ['src/skins/calm/modules/_card.scss', 1],
    ['skins/calm/_base.scss', 1],
    ['src/skins/calm/_name-structure.scss', 1],
    ['src/components/_ordinary.scss', 0],
  ])(
    'matches the consumer file %s from a nested config',
    async (file, count) => {
      const warnings = await lint(file, css(['display: flex']));
      expect(warnings).toHaveLength(count);
    },
  );

  it.each([
    [`${fixture}/skins/calm/finish.scss`, 1],
    [`${fixture}/skins/calm/finish/index.scss`, 1],
    [`${fixture}/skins/unused/finish/index.scss`, 0],
    ['src/layout/example/skins/calm/nested/_helper.scss', 1],
  ])('checks installed beside modules in %s', async (file, count) => {
    const warnings = await lint(file, css(['display: flex', 'color: plum']));
    expect(warnings.map(({ text }) => text)).toEqual(
      Array.from({ length: count }, () =>
        expect.stringContaining('Move the layout declaration'),
      ),
    );
  });

  it.each([
    ['calm', 'Move the layout declaration'],
    ['unused', 'Move the design declaration'],
  ])(
    'keeps the correct lint mode for %s structure filenames',
    async (skin, message) => {
      const warnings = await lint(
        `${fixture}/skins/${skin}/_finish-structure.scss`,
        css(['display: flex', 'color: plum']),
      );
      expect(warnings.map(({ text }) => text)).toEqual([
        expect.stringContaining(message),
      ]);
    },
  );

  it('retains empty defaults for palette and role patterns, colours and exceptions', async () => {
    const skin = await lint(
      exampleSkin,
      css([
        '--pigment-tint: plum',
        '--ink-light: teal',
        'margin: 0 !important',
      ]),
    );
    const structure = await lint(
      exampleStructure,
      css(['outline-color: var(--ink-focus, CanvasText)']),
    );
    expect(skin.map(({ text }) => text)).toEqual([
      expect.stringContaining('Reserve !important'),
    ]);
    expect(structure.map(({ text }) => text)).toEqual([
      expect.stringContaining('Move the design declaration'),
    ]);
  });

  it.each(['structure', 'skin'])(
    'rejects palette definitions and references in %s',
    async (mode) => {
      const warnings = await lint(
        `${fixture}/_configured-${mode}.scss`,
        `
@property --pigment-warm {
  syntax: '<color>';
  inherits: true;
  initial-value: CanvasText;
}
@include paint(var(--PIGMENT-warm));
.callout {
  --pigment-warm: CanvasText;
  --example: var(--ordinary, color-mix(in srgb, var(--pigment-warm), CanvasText));
}
`,
        'configured',
      );
      expect(warnings.map(({ text }) => text)).toEqual(
        Array.from({ length: 4 }, () =>
          expect.stringContaining('palette tokens'),
        ),
      );
    },
  );

  it('allows configured colour role references in structure with neutral fallbacks', async () => {
    const warnings = await lint(
      exampleStructure,
      css([
        'outline-color: var(--ink-focus-dark, Highlight)',
        'color: var(--ink-focus, magenta)',
        'border-color: var(--ink-body)',
      ]),
      'configured',
    );
    expect(warnings.map(({ line }) => line)).toEqual([3, 4]);
  });

  it('requires all selectors, the property, file and an optional value to match important exceptions', async () => {
    const source = `
.callout:focus-visible {
  outline: 2px solid currentColor !important;
}
.screen-reader, .assistive {
  position: absolute !important;
}
.assistive {
  position: fixed !important;
}
.callout:focus-visible, .callout:active {
  outline: 1px dotted currentColor !important;
}
`;
    const baseWarnings = await lint(
      'src/base/_site-structure.scss',
      source,
      'configured',
    );
    const otherWarnings = await lint(exampleStructure, source, 'configured');
    expect(baseWarnings.map(({ line }) => line)).toEqual([9, 12]);
    expect(otherWarnings).toHaveLength(4);
  });

  it('permits only remaps or CSS-wide keywords for skin role definitions', async () => {
    const warnings = await lint(
      exampleSkin,
      css([
        '--ink-link: var(--ink-emphasis)',
        '--ink-focus: var(--ink-outline, CanvasText)',
        '--ink-muted: color-mix(in oklch, var(--ink-link) 35%, transparent)',
        '--ink-hover: color-mix(in srgb, 25% currentColor, var(--ink-link, ButtonText))',
        '--ink-body: color-mix(in srgb, var(--ink-muted), var(--ink-strong))',
        '--ink-disabled: revert-layer',
        '--ink-selected: inherit',
        '--example: var(--unrelated)',
        '--ink-invalid-literal: oklch(0.4 0.2 0.3)',
        '--ink-invalid-palette: var(--pigment-warm)',
        '--ink-invalid-fallback: var(--ink-link, rebeccapurple)',
        '--ink-invalid-mix: color-mix(in srgb, var(--ink-link), red)',
        '--ink-invalid-neutral: color-mix(in srgb, transparent, currentColor)',
        '--ink-invalid-word: CanvasText',
      ]),
      'configured',
    );
    expect(
      warnings
        .filter(({ text }) => text.includes('skin roles only remap'))
        .map(({ line }) => line),
    ).toEqual([10, 11, 12, 13, 14, 15]);
    expect(
      warnings.filter(({ text }) => text.includes('palette tokens')),
    ).toHaveLength(1);
  });

  it('requires a reason when a relevant violation is suppressed', async () => {
    const source = (reason) => `
.callout {
  /* stylelint-disable-next-line ${ruleName}${reason} */
  display: none;
}
`;
    const without = await lint(exampleSkin, source(''));
    const withReason = await lint(
      exampleSkin,
      source(' -- A decorative placeholder is emptied.'),
    );
    expect(without.map(({ rule }) => rule)).toEqual([
      '--report-descriptionless-disables',
    ]);
    expect(withReason).toEqual([]);
  });
});
