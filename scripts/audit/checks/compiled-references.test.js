/** @file Exercise the migration against Core's real discovery and fix pipeline. */

import { spawnSync } from 'node:child_process';
import { readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { runAudits } from '../index.js';
import { applyAuditFixes } from '../fix.js';
import {
  makeTempProject,
  removeTempProject,
  writeFile,
} from '../test-utils.js';

let projectDir;
const put = (name, source) => writeFile(projectDir, name, source);
const scan = () =>
  runAudits({ projectDir }).findings.filter(
    ({ id }) => id === 'stale-compiled-reference',
  );
const fix = (findings, dryRun = false) =>
  applyAuditFixes(findings, { projectDir, dryRun });
const read = (path) => readFileSync(path, 'utf8');
const roots = [
  {
    name: 'components',
    directory: './src/components',
    storybook: ['catalog.json'],
  },
  { name: 'foundation', directory: './src/design', storybook: ['samples/**'] },
  { name: 'preview', directory: './src/examples', storybook: true },
];

function configure(
  structureImplementations,
  platform = 'drupal',
  singleDirectoryComponents = true,
) {
  put(
    'project.emulsify.json',
    JSON.stringify({
      project: {
        name: 'Theme',
        machineName: 'theme',
        platform,
        singleDirectoryComponents,
      },
      variant: { structureImplementations },
    }),
  );
}
beforeEach(() => {
  projectDir = makeTempProject();
});
afterEach(() => removeTempProject(projectDir));

it('uses the final SDC locations even when stale split files are on disk and preserves YAML bytes', () => {
  configure(roots);
  for (const ext of ['js', 'scss', 'twig', 'component.yml'])
    put('src/components/card/card.' + ext);
  put('dist/css/card/card.css');
  for (const ext of ['css', 'js', 'twig']) put('components/card/card.' + ext);
  const source =
    'theme:\r\n  css:\r\n    theme:\r\n      "./dist/css/card/card.css?v=1": {} # keep\r\n  js: {dist/js/card/card.js: {}}\r\n';
  const path = put('theme.libraries.yml', source);
  const info = put(
    'theme.info.yml',
    'libraries-override:\n  theme/base:\n    js:\n      old: "dist/components/card/card.twig"\n',
  );
  const findings = scan();
  expect(findings).toHaveLength(3);
  expect(findings.every(({ severity }) => severity === 'error')).toBe(true);
  expect(fix(findings, true).applied).toHaveLength(3);
  expect(read(path)).toBe(source);
  expect(fix(findings).applied).toHaveLength(3);
  expect(read(path)).toBe(
    source.replace('dist/css', 'components').replace('dist/js', 'components'),
  );
  expect(read(info)).toContain('old: "components/card/card.twig"');
  expect(scan()).toEqual([]);
});

it('uses the declared name, Storybook globs, whole roots and prefixes before the first build', () => {
  configure(roots, 'wordpress', false);
  for (const file of [
    'type.scss',
    'sb-type.scss',
    'cl-type.js',
    'samples/demo.scss',
  ])
    put('src/design/' + file);
  put('src/examples/grid.js');
  const php = put(
    'inc/scripts.php',
    [
      '<?php wp_enqueue_style("a", get_template_directory_uri() . "/dist/css/src/design/type.css");',
      'wp_register_script("b", get_theme_file_uri("dist/js/src/design/cl-type.js"));',
      'wp_register_style("c", "dist/storybook/src/design/sb-type.css");',
      'wp_enqueue_script("d", "dist/js/src/examples/grid.js");',
      'wp_enqueue_style("e", "dist/foundation/samples/demo.css");',
    ].join('\n'),
  );
  const findings = scan();
  expect(findings.map((f) => f.fix?.replacement)).toEqual([
    'dist/foundation/type.css',
    'dist/storybook/foundation/cl-type.js',
    'dist/storybook/foundation/sb-type.css',
    'dist/storybook/preview/grid.js',
    'dist/storybook/foundation/samples/demo.css',
  ]);
  fix(findings);
  expect(read(php)).toContain(
    'get_template_directory_uri() . "/dist/foundation/type.css"',
  );
  expect(scan()).toEqual([]);
});

it('keeps discovered WordPress globals under dist/global when fixing 4.6.1 enqueues', () => {
  configure(undefined, 'wordpress', false);
  put('src/foundation/foundation.scss');
  put('src/global/editor/editor.js');
  const php = put(
    'functions.php',
    [
      '<?php wp_enqueue_style("theme", get_theme_file_uri("dist/global/foundation/css/foundation.css"));',
      'wp_enqueue_script("editor", "dist/global/global/editor/js/editor.js");',
    ].join('\n'),
  );
  const findings = scan();
  expect(findings.map((f) => f.fix?.replacement)).toEqual([
    'dist/global/foundation/foundation.css',
    'dist/global/editor/editor.js',
  ]);
  fix(findings);
  expect(read(php)).toContain(
    'get_theme_file_uri("dist/global/foundation/foundation.css")',
  );
  expect(scan()).toEqual([]);
});

it('corrects unprefixed WordPress globals before the first build', () => {
  configure(undefined, 'wordpress', false);
  put('src/foundation/foundation.scss');
  put('src/layout/grid.js');
  put('src/layout/print.css');
  put(
    'functions.php',
    [
      '<?php wp_enqueue_style("theme", "dist/foundation/foundation.css");',
      'wp_enqueue_script("grid", "dist/layout/grid.js");',
      'wp_register_style("print", "dist/layout/print.css");',
    ].join('\n'),
  );
  expect(scan().map((f) => f.fix?.replacement)).toEqual([
    'dist/global/foundation/foundation.css',
    'dist/global/layout/grid.js',
    'dist/global/layout/print.css',
  ]);
});

it('checks discovered roots, missing files and custom on-disk assets without guessing by basename', () => {
  configure(undefined, 'none', false);
  put('src/foundation/type.scss');
  put('src/foundation/type.twig');
  put('dist/custom/type.css');
  put(
    'theme.info.yml',
    'libraries-extend:\n  theme/base: [dist/global/foundation/css/type.css, dist/global/foundation/type.twig, dist/custom/type.css, dist/missing/type.css, dist/foundation/type.css]\n',
  );
  const findings = scan();
  expect(findings.map((f) => f.fix?.replacement)).toEqual([
    'dist/foundation/type.css',
    'dist/foundation/type.twig',
    undefined,
    undefined,
  ]);
  expect(findings[2].details.join(' ')).toContain('dist/foundation/type.css');
  expect(findings[3].message).toMatch(/missing/i);
});

it('reports excluded sources and ambiguous sanitized 4.x keys without rewriting them', () => {
  configure(roots);
  for (const file of ['guide.mdx', 'type.print.scss', 'typeprint.scss'])
    put('src/design/' + file);
  put('src/components/catalog.json');
  put(
    'theme.info.yml',
    'libraries-override:\n  lib/base: [dist/components/catalog.json, dist/foundation/guide.mdx, dist/css/src/design/typeprint.css]\n',
  );
  const findings = scan();
  expect(findings).toHaveLength(3);
  expect(findings.every((f) => !f.fix)).toBe(true);
  expect(findings[0].details.join(' ')).toContain(
    'src/components/catalog.json',
  );
  expect(findings[1].details.join(' ')).toContain('src/design/guide.mdx');
  expect(findings[2].details.join(' ')).toContain(
    'dist/foundation/type.print.css',
  );
  expect(findings[2].details.join(' ')).toContain(
    'dist/foundation/typeprint.css',
  );
});

it('keeps split paths for an overlapping component root and protects linked config files', () => {
  configure([{ name: 'components', directory: './components' }, roots[1]]);
  put('components/card/card.component.yml');
  put('components/card/card.js');
  put('src/design/type.scss');
  const target = put(
    'other.txt',
    'lib:\n  js:\n    dist/js/card/card.js: {}\n  css:\n    theme:\n      dist/css/src/design/type.css: {}\n',
  );
  symlinkSync(target, join(projectDir, 'theme.libraries.yml'));
  const findings = scan();
  expect(findings).toHaveLength(1);
  expect(findings[0].fix).toBeUndefined();
  expect(findings[0].details.join(' ')).toContain('dist/foundation/type.css');
});

it('leaves YAML mappings intact when an edit would duplicate a key', () => {
  configure(roots);
  put('src/design/type.scss');
  const source =
    'lib:\n  css:\n    theme:\n      dist/css/src/design/type.css: {}\n      dist/foundation/type.css: {media: print}\n';
  const path = put('theme.libraries.yml', source);
  const findings = scan();
  expect(findings).toHaveLength(1);
  expect(findings[0].details.join(' ')).toContain('duplicate');
  expect(fix(findings).applied).toHaveLength(0);
  expect(read(path)).toBe(source);
});

it('does not infer a fallback layout for declared roots or rewrite paths that need escaping', () => {
  configure(roots, 'wordpress', false);
  put('src/design/type.scss');
  put('src/design/o\x27clock.scss');
  put('dist/foundation/css/type.css');
  const php = put(
    'functions.php',
    [
      '<?php wp_register_style("type", "dist/foundation/css/type.css");',
      'wp_enqueue_style("time", \x27dist/css/src/design/oclock.css\x27);',
    ].join('\n'),
  );
  const findings = scan();
  expect(findings).toHaveLength(1);
  expect(findings[0].details.join(' ')).toContain(
    'dist/foundation/o\x27clock.css',
  );
  expect(fix(findings).applied).toHaveLength(0);
  expect(read(php)).toContain('dist/css/src/design/oclock.css');
});

it('resolves a fallback Storybook stylesheet outside an existing src tree', () => {
  configure(undefined, 'none', false);
  put('src/base/type.scss');
  put('components/card/sb-card.scss');
  put(
    'theme.info.yml',
    'ckeditor5-stylesheets: [dist/storybook/card/sb-card.css]',
  );
  expect(scan()).toMatchObject([
    { fix: { replacement: 'dist/storybook/components/card/sb-card.css' } },
  ]);
});

it('finds Storybook-only static files and scripts previously in the Drupal mirror', () => {
  configure([{ ...roots[0], storybook: ['card/demo.*'] }]);
  put('src/components/card/card.component.yml');
  put('src/components/card/demo.twig');
  put('src/components/card/demo.js');
  put(
    'theme.info.yml',
    'libraries-override: {lib/theme: [components/card/demo.twig, components/card/demo.js]}',
  );
  const findings = scan();
  expect(findings).toHaveLength(2);
  expect(findings[0].fix).toBeUndefined();
  expect(findings[1].fix.replacement).toBe(
    'dist/storybook/components/card/demo.js',
  );
});

it('keeps --fail-on error red after an edit until the new output is actually built', () => {
  configure([roots[1]], 'none', false);
  put('src/design/type.scss');
  put('dist/css/src/design/type.css');
  put(
    'theme.info.yml',
    'ckeditor5-stylesheets: [dist/css/src/design/type.css]\n',
  );
  const audit = () =>
    spawnSync(
      process.execPath,
      [
        'scripts/audit.js',
        '--root',
        projectDir,
        '--fix',
        '--fail-on',
        'error',
        '--json',
      ],
      { encoding: 'utf8' },
    );
  const result = audit();
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout)).toMatchObject({
    schemaVersion: 1,
    fixes: {
      applied: [
        {
          from: 'dist/css/src/design/type.css',
          to: 'dist/foundation/type.css',
        },
      ],
    },
    findings: [
      {
        id: 'stale-compiled-reference',
        message: expect.stringContaining(
          'missing from the build: dist/foundation/type.css',
        ),
      },
    ],
  });
  put('dist/foundation/type.css');
  expect(audit().status).toBe(0);
});
