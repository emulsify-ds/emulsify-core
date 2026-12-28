/**
 * @file Tests for the develop reporter plugin, rendering, and format helpers.
 */

import { createDiagnosticsCollector } from '../reporter/diagnostics.js';
import {
  countEntries,
  developReporterPlugin,
  resolveSourceGlob,
} from '../reporter/index.js';
import {
  createStyler,
  displayLocation,
  displayPath,
  formatClockTime,
  formatDuration,
  platformLabel,
  pluralize,
  supportsColor,
  supportsUnicode,
} from '../reporter/format.js';
import {
  formatLineList,
  renderBanner,
  renderRebuild,
  renderSummary,
} from '../reporter/render.js';
import { isWatchInvocation } from '../reporter/watch-mode.js';

const plain = createStyler(false);
const writeBundle = (plugin, ...args) => plugin.writeBundle.handler(...args);

// Built rather than written literally so the fixture keeps the apostrophe that
// real Sass output contains without tripping the single-quote lint rule.
const APOSTROPHE = String.fromCharCode(39);
const MISSING_STYLESHEET = `Can${APOSTROPHE}t find stylesheet to import.`;

/**
 * Build a plugin harness with captured output and a controllable clock.
 *
 * @param {{platform?: string, projectDir?: string}} [env] - Environment overrides.
 * @returns {{plugin: object, lines: string[], collector: object, advance: (ms: number) => void}} Harness.
 */
function createHarness(env = {}) {
  const lines = [];
  const collector = createDiagnosticsCollector();
  let currentTime = 0;

  const plugin = developReporterPlugin({
    env: {
      projectDir: '/project',
      platform: 'drupal',
      projectStructure: {
        sourceRootRecords: [
          { name: 'components', directory: '/project/src/components' },
          { name: 'global', directory: '/project/src' },
        ],
      },
      ...env,
    },
    diagnostics: collector,
    write: (line) => lines.push(line),
    now: () => currentTime,
    clock: () => new Date(2026, 6, 25, 14, 31, 22),
    colorEnabled: false,
    unicodeEnabled: true,
    version: '4.2.1',
  });

  return {
    plugin,
    lines,
    collector,
    advance: (milliseconds) => {
      currentTime += milliseconds;
    },
  };
}

/**
 * Build a resolved-config shape for the plugin's configResolved hook.
 *
 * @param {{watch?: object|null, entries?: number}} [options] - Config inputs.
 * @returns {object} Resolved config.
 */
const resolvedConfig = ({
  watch = {},
  entries = 28,
  sourceDir = '/project/src/components',
} = {}) => ({
  build: {
    watch,
    outDir: 'dist/',
    rollupOptions: {
      input: Object.fromEntries(
        Array.from({ length: entries }, (_, index) => [
          `entry-${index}`,
          `${sourceDir}/${index}.js`,
        ]),
      ),
    },
  },
});

describe('develop reporter plugin gating', () => {
  it('applies only to build so the Storybook dev server never runs it', () => {
    const { plugin } = createHarness();
    expect(plugin.apply).toBe('build');
  });

  it('reports after output producers and waits for their hooks to finish', () => {
    const { plugin } = createHarness();

    expect(plugin.writeBundle).toMatchObject({
      order: 'post',
      sequential: true,
      handler: expect.any(Function),
    });
  });

  it('prints the banner and a completed one-shot summary exactly once', () => {
    const { plugin, lines } = createHarness();

    plugin.configResolved(resolvedConfig({ watch: null }));
    expect(lines.join('\n')).toContain('core 4.2.1');
    plugin.buildStart();
    plugin.buildEnd();
    writeBundle(
      plugin,
      {},
      {
        'card.js': { type: 'chunk', code: 'x'.repeat(10) },
        'card.css': { type: 'asset', source: 'y'.repeat(5) },
      },
    );

    expect(lines.join('\n')).not.toContain('built in');
    plugin.closeBundle();
    plugin.closeBundle();

    const output = lines.join('\n');
    expect(lines.filter((line) => line.includes('core 4.2.1'))).toHaveLength(1);
    expect(lines.filter((line) => line.includes('built in'))).toHaveLength(1);
    expect(output).toContain('platform');
    expect(output).toContain('Drupal');
    expect(output).toContain('src/components/');
    expect(output).toContain('28 entries');
    const outputIndex = lines.findIndex((line) => line.includes('2 files'));
    expect(lines.slice(outputIndex, outputIndex + 2)).toEqual([
      '      output     dist/             2 files     15 B',
      '                 └ largest   10 B  card.js',
    ]);
    expect(output).not.toContain('watching');
  });

  it('prints the wordmark banner once when a watch build resolves', () => {
    const { plugin, lines } = createHarness();

    plugin.configResolved(resolvedConfig());

    const output = lines.join('\n');
    expect(output).toContain('█▀▀ █▀▄▀█ █ █ █   █▀▀ █ █▀▀ █ █');
    expect(output).toContain('core 4.2.1');
  });

  it('leaves the project facts to the summary, which can see the output', () => {
    const { plugin, lines } = createHarness();

    plugin.configResolved(resolvedConfig());

    // `configResolved` runs before the build, so anything it printed about
    // `dist/` would be a guess. The facts belong with the write tally.
    const banner = lines.join('\n');
    expect(banner).not.toContain('platform');
    expect(banner).not.toContain('input');
    expect(banner).not.toContain('output');
  });

  it.each([
    { name: 'theme watch', watch: {}, isStorybookBuild: false },
    { name: 'theme build', watch: null, isStorybookBuild: false },
    { name: 'Storybook build', watch: null, isStorybookBuild: true },
  ])(
    'warns once about an unreadable config in $name',
    ({ name, watch, isStorybookBuild }) => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const env = {
          platform: 'none',
          SDC: false,
          outputStrategy: 'dist',
          isStorybookBuild,
          projectConfigError: {
            path: `/project/${name}/project.emulsify.json`,
            message: 'Unexpected token at line 2 column 6',
            line: 2,
            column: 6,
          },
        };
        const config = resolvedConfig({ watch });
        createHarness(env).plugin.configResolved(config);
        createHarness(env).plugin.configResolved(config);

        expect(warn).toHaveBeenCalledTimes(1);
        const [message] = warn.mock.calls[0];
        expect(message).toContain('project.emulsify.json');
        expect(message).toContain('Ignored');
        expect(message).toContain('"Unexpected token at line 2 column 6"');
        expect(message).toContain('platform none');
        expect(message).toContain('SDC off');
        expect(message).toContain('output strategy dist');
      } finally {
        warn.mockRestore();
      }
    },
  );

  it('reports each cycle exactly once across overlapping lifecycle hooks', () => {
    const { plugin, lines } = createHarness();

    plugin.configResolved(resolvedConfig());
    lines.length = 0;

    plugin.buildStart();
    writeBundle(plugin);
    plugin.closeBundle();

    const built = lines.filter((line) => line.includes('built in'));
    expect(built).toHaveLength(1);
  });
});

describe('develop reporter output', () => {
  it('summarizes a clean first build', () => {
    const { plugin, lines, advance } = createHarness();

    plugin.configResolved(resolvedConfig());
    lines.length = 0;
    plugin.buildStart();
    advance(1420);
    writeBundle(plugin);

    // `dist/` is written, not watched. The label names the directory the source
    // roots share, which is what Rollup's module graph is rooted in.
    expect(lines.join('\n')).toContain('✓ built in 1.42 s · watching src/');
  });

  it('names both final destinations when component output is mirrored', () => {
    const { plugin, lines } = createHarness({
      projectStructure: {
        mirrorComponentOutput: true,
        output: { components: 'components' },
        sourceRootRecords: [
          { name: 'components', directory: '/project/src/components' },
          { name: 'global', directory: '/project/src' },
        ],
      },
    });

    plugin.configResolved(resolvedConfig());
    lines.length = 0;
    plugin.buildStart();
    writeBundle(
      plugin,
      {},
      {
        'global/style.css': { type: 'asset', source: 'a'.repeat(4) },
        'storybook/preview.js': { type: 'chunk', code: 'b'.repeat(2) },
        'components/card/card.js': { type: 'chunk', code: 'c'.repeat(10) },
        'components/card/card.css': { type: 'asset', source: 'd'.repeat(5) },
      },
    );

    const outputIndex = lines.findIndex((line) => line.includes('output'));
    expect(lines.slice(outputIndex, outputIndex + 6)).toEqual([
      '      output     dist/             2 files      6 B',
      '                 └ largest    4 B  global/style.css',
      '                 components/       2 files     15 B',
      '                 └ largest   10 B  card/card.js',
      '                 ──────────────────────────────────',
      '                 total             4 files     21 B',
    ]);
  });

  it('names the watched sources, not the output directory', () => {
    const { plugin, lines, advance } = createHarness({
      projectStructure: {
        sourceRootRecords: [
          { name: 'components', directory: '/project/components' },
        ],
      },
    });

    plugin.configResolved(
      resolvedConfig({ sourceDir: '/project/components/atoms' }),
    );
    lines.length = 0;
    plugin.buildStart();
    advance(1000);
    writeBundle(plugin);

    const output = lines.join('\n');
    expect(output).toContain('watching components/');
    expect(output).not.toContain('watching dist/');
  });

  it('falls back to a generic label when the roots share no parent', () => {
    const { plugin, lines, advance } = createHarness({
      projectStructure: {
        sourceRootRecords: [
          { name: 'components', directory: '/project/components' },
          { name: 'tokens', directory: '/project/src/tokens' },
        ],
      },
    });

    plugin.configResolved(resolvedConfig());
    lines.length = 0;
    plugin.buildStart();
    advance(1000);
    writeBundle(plugin);

    // Naming either root would be a lie about the other, and naming the project
    // root would suggest the whole tree is watched.
    expect(lines.join('\n')).toContain('watching sources');
  });

  it('folds a build error into the summary rather than interrupting', () => {
    const { plugin, lines, advance } = createHarness();

    plugin.configResolved(resolvedConfig());
    lines.length = 0;
    plugin.buildStart();
    advance(900);
    plugin.buildEnd(
      Object.assign(new Error(`[vite:css] [sass] ${MISSING_STYLESHEET}`), {
        loc: {
          file: '/project/src/components/templates/templates.scss',
          line: 1,
        },
      }),
    );

    const output = lines.join('\n');
    expect(output).toContain('✗ build failed after 900 ms');
    expect(output).toContain('✗ 1 error');
    expect(output).toContain('src/components/templates/templates.scss:1');
    expect(output).toContain(MISSING_STYLESHEET);
  });

  it('keeps a failed verdict when an aggregate contains only falsy errors', () => {
    const { plugin, lines, collector, advance } = createHarness();

    plugin.configResolved(resolvedConfig());
    lines.length = 0;
    plugin.buildStart();
    advance(900);
    plugin.buildEnd(
      Object.assign(new Error('Build failed with 1 error:'), {
        errors: [null],
      }),
    );

    const output = lines.join('\n');
    expect(output).toContain('✗ build failed after 900 ms');
    expect(output).not.toContain('✓ built in 900 ms');
    expect(collector.snapshot().errors).toEqual([
      expect.objectContaining({ message: 'Build failed with 1 error:' }),
    ]);
  });

  it('replaces repeated sass output with a single deduplicated tally', () => {
    const { plugin, lines, collector, advance } = createHarness();

    plugin.configResolved(resolvedConfig());
    lines.length = 0;
    plugin.buildStart();

    for (let index = 0; index < 20; index += 1) {
      collector.recordDeprecation({
        id: 'slash-div',
        file: '/project/src/components/base/_variables.scss',
        line: 30,
      });
    }
    for (let index = 0; index < 5; index += 1) {
      collector.recordDeprecation({
        id: 'global-builtin',
        file: '/project/src/components/base/_breakpoints.scss',
        line: 195,
      });
    }

    advance(1420);
    writeBundle(plugin);

    const output = lines.join('\n');
    expect(output).toContain('! 25 sass deprecations · 2 files');
    expect(output).not.toContain('\n\n\n');
    expect(output).toMatch(/lines\s+count\s+deprecation\s+fix/);
    // Each file heads its own worklist, with the kind, count, and fix beneath.
    expect(output).toContain('src/components/base/_variables.scss');
    expect(output).toContain(':30');
    expect(output).toContain('20×');
    expect(output).toContain('slash-div');
    expect(output).toContain('$a/$b → math.div($a, $b)');
    expect(output).toContain('src/components/base/_breakpoints.scss');
    expect(output).toContain('map-get() → map.get()');
    // Dart Sass prints a formatted block per occurrence, so 25 deprecations cost
    // upwards of a hundred lines raw. The budget covers the whole summary — the
    // project facts, the section dividers, and the blank lines between them — not
    // just the tally, and it is what stops the block growing back toward the
    // output it replaced.
    expect(lines.length).toBeLessThan(28);
  });

  it('lists each deprecation once per file with every affected line', () => {
    const { plugin, lines, collector } = createHarness();

    plugin.configResolved(resolvedConfig());
    lines.length = 0;
    plugin.buildStart();

    // The same deprecation on several lines of one partial is one edit, so it
    // must not produce one row per line.
    for (const line of [30, 31, 32]) {
      for (let index = 0; index < 4; index += 1) {
        collector.recordDeprecation({
          id: 'slash-div',
          file: '/project/src/_variables.scss',
          line,
        });
      }
    }

    writeBundle(plugin);

    const rows = lines.filter((line) => line.includes('slash-div'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain(':30,31,32');
    expect(rows[0]).toContain('12×');
  });

  it('emits one runnable migrator command and names the rest', () => {
    const { plugin, lines, collector } = createHarness();

    plugin.configResolved(resolvedConfig());
    lines.length = 0;
    plugin.buildStart();

    for (let index = 0; index < 9; index += 1) {
      collector.recordDeprecation({
        id: 'slash-div',
        file: '/project/src/a.scss',
        line: 1,
      });
    }
    collector.recordDeprecation({
      id: 'color-functions',
      file: '/project/src/b.scss',
      line: 2,
    });

    writeBundle(plugin);

    const output = lines.join('\n');
    // sass-migrator runs exactly one migration per invocation, so a combined
    // command such as "division,color" would not work.
    const quote = String.fromCharCode(39);
    expect(output).toContain(
      `npx sass-migrator division ${quote}src/**/*.scss${quote}`,
    );
    expect(output).toContain('(then: color)');
    expect(output).not.toContain('division,color');
    expect(output).not.toContain('<paths>');
  });

  it('omits the migrator command when no deprecation has one', () => {
    const { plugin, lines, collector } = createHarness();

    plugin.configResolved(resolvedConfig());
    lines.length = 0;
    plugin.buildStart();
    collector.recordDeprecation({
      id: 'mixed-decls',
      file: '/project/src/a.scss',
      line: 4,
    });
    writeBundle(plugin);

    const output = lines.join('\n');
    expect(output).toContain('move declarations above nested rules');
    expect(output).not.toContain('sass-migrator');
  });

  it('prints a compact line for rebuilds instead of a second summary', () => {
    const { plugin, lines, advance } = createHarness();

    plugin.configResolved(resolvedConfig());
    plugin.buildStart();
    writeBundle(plugin);
    expect(lines.at(-1)).toBe('  ✓ built in 0 ms · watching src/');
    expect(lines.join('\n')).not.toContain('\n\n\n');
    lines.length = 0;

    plugin.buildStart();
    plugin.watchChange('/project/src/components/card/card.scss');
    advance(84);
    writeBundle(plugin);

    expect(lines).toEqual([
      '  14:31:22 ~ src/components/card/card.scss · rebuilt in 84 ms',
    ]);
  });

  it('attributes package files only for the first watch summary', () => {
    const { plugin, lines, advance } = createHarness();
    const readModules = jest.fn(() => ({
      '/project/node_modules/lit/index.js': { renderedLength: 42 },
    }));
    const bundle = {
      'card.js': { type: 'chunk', isEntry: true, code: 'x'.repeat(20) },
      'vendor.js': {
        type: 'chunk',
        isEntry: false,
        code: 'y'.repeat(60),
        get modules() {
          return readModules();
        },
      },
      'font.woff2': {
        type: 'asset',
        source: new Uint8Array(80),
        originalFileNames: ['node_modules/storybook/assets/font.woff2'],
      },
    };

    plugin.configResolved({ ...resolvedConfig(), root: '/project' });
    expect(lines.join('\n')).not.toContain('packages');
    plugin.buildStart();
    writeBundle(plugin, {}, bundle);

    const outputIndex = lines.findIndex((line) => line.includes('3 files'));
    expect(lines.slice(outputIndex, outputIndex + 5)).toEqual([
      '      output     dist/             3 files    160 B',
      '                 └ largest   20 B  card.js',
      '',
      '      packages   2 packages                   140 B',
      '                 └ largest   80 B  storybook/assets/font.woff2',
    ]);
    expect(readModules).toHaveBeenCalled();

    lines.length = 0;
    readModules.mockClear();
    plugin.buildStart();
    plugin.watchChange('/project/src/components/card/card.js');
    advance(84);
    writeBundle(plugin, {}, bundle);

    expect(readModules).not.toHaveBeenCalled();
    expect(lines).toEqual([
      '  14:31:22 ~ src/components/card/card.js · rebuilt in 84 ms',
    ]);
  });

  it('does not repeat the deprecation tally on every rebuild', () => {
    const { plugin, lines, collector, advance } = createHarness();

    plugin.configResolved(resolvedConfig());
    plugin.buildStart();
    writeBundle(plugin);
    lines.length = 0;

    plugin.buildStart();
    collector.recordDeprecation({
      id: 'slash-div',
      file: '/project/src/a.scss',
      line: 3,
    });
    advance(50);
    writeBundle(plugin);

    expect(lines.join('\n')).not.toContain('sass deprecations');
  });

  it('names additional changed files without listing them all', () => {
    const { plugin, lines } = createHarness();

    plugin.configResolved(resolvedConfig());
    plugin.buildStart();
    writeBundle(plugin);
    lines.length = 0;

    plugin.buildStart();
    plugin.watchChange('/project/src/a.scss');
    plugin.watchChange('/project/src/b.scss');
    plugin.watchChange('/project/src/c.scss');
    writeBundle(plugin);

    expect(lines[0]).toContain('src/a.scss +2');
  });

  it('surfaces errors on a failed rebuild', () => {
    const { plugin, lines } = createHarness();

    plugin.configResolved(resolvedConfig());
    plugin.buildStart();
    writeBundle(plugin);
    lines.length = 0;

    plugin.buildStart();
    plugin.watchChange('/project/src/a.scss');
    plugin.buildEnd(
      Object.assign(new Error('undefined variable'), {
        id: '/project/src/a.scss',
      }),
    );

    const output = lines.join('\n');
    expect(output).toContain('✗ src/a.scss');
    expect(output).toContain('rebuild failed');
    expect(output).toContain('undefined variable');
  });
});

describe('rendering helpers', () => {
  const emptySnapshot = createDiagnosticsCollector().snapshot();

  it('carries the core version under the wordmark', () => {
    const banner = renderBanner({ version: '1.0.0', styler: plain }).join('\n');

    expect(banner).toContain('core 1.0.0');
  });

  it('falls back to plain text where block glyphs would not render', () => {
    const banner = renderBanner({
      version: '1.0.0',
      unicode: false,
      styler: plain,
    }).join('\n');

    // Mojibake reads as breakage, so the wordmark is dropped, not mangled.
    expect(banner).not.toContain('█');
    expect(banner).toContain('EMULSIFY');
    expect(banner).toContain('core 1.0.0');
  });

  it('caps listed errors and reports the remainder as a count', () => {
    const collector = createDiagnosticsCollector();
    for (let index = 0; index < 8; index += 1) {
      collector.recordError({
        message: `boom ${index}`,
        file: `/project/${index}.scss`,
        line: 1,
      });
    }

    const output = renderSummary({
      snapshot: collector.snapshot(),
      durationMs: 100,
      projectDir: '/project',
      styler: plain,
    }).join('\n');

    expect(output).toContain('✗ 8 errors');
    expect(output).toContain('+3 more');
    expect(output).not.toContain('mores');
    expect(output).not.toContain('boom 7');
  });

  it('reports a locationless deprecation without an empty file table', () => {
    const collector = createDiagnosticsCollector();
    collector.recordDeprecation({ id: 'legacy-js-api' });

    const output = renderSummary({
      snapshot: collector.snapshot(),
      durationMs: 10,
      projectDir: '/project',
      styler: plain,
    }).join('\n');

    expect(output).toContain('! 1 sass deprecation');
    expect(output).not.toContain('0 files');
    expect(output).not.toMatch(/lines\s+count\s+deprecation\s+fix/);
    expect(output).not.toContain('render() → compile()');
  });

  it('reports a failed summary from the snapshot when enriched import rows are absent', () => {
    const output = renderSummary({
      snapshot: {
        ...emptySnapshot,
        importErrors: [{ message: MISSING_STYLESHEET }],
      },
      durationMs: 1200,
      importErrors: {},
      styler: plain,
    }).join('\n');

    expect(output).toContain('✗ build failed after 1.20 s');
    expect(output).not.toContain('✓ built in 1.20 s');
  });

  it('caps the deprecation kinds listed under one file', () => {
    const collector = createDiagnosticsCollector();
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) {
      collector.recordDeprecation({ id, file: '/project/x.scss', line: 1 });
    }

    const output = renderSummary({
      snapshot: collector.snapshot(),
      durationMs: 10,
      projectDir: '/project',
      styler: plain,
    }).join('\n');

    expect(output).toContain('+2 more kinds');
  });

  it('caps the files listed in the worklist', () => {
    const collector = createDiagnosticsCollector();
    for (const index of [1, 2, 3, 4, 5, 6]) {
      collector.recordDeprecation({
        id: 'slash-div',
        file: `/project/f${index}.scss`,
        line: 1,
      });
    }

    const output = renderSummary({
      snapshot: collector.snapshot(),
      durationMs: 10,
      projectDir: '/project',
      styler: plain,
    }).join('\n');

    expect(output).toContain('+2 more files');
  });

  it('aligns the deprecation header above the columns it labels', () => {
    const collector = createDiagnosticsCollector();
    collector.recordDeprecation({
      id: 'slash-div',
      file: '/project/src/_variables.scss',
      line: 30,
    });

    const output = renderSummary({
      snapshot: collector.snapshot(),
      durationMs: 10,
      projectDir: '/project',
      styler: plain,
    }).join('\n');

    const rendered = output.split('\n');
    // The headline also contains the word "deprecation", so match the header
    // by its full column sequence rather than a single label.
    const header = rendered.find((line) =>
      /lines\s+count\s+deprecation/.test(line),
    );
    const row = rendered.find((line) => line.includes('slash-div'));

    // The header sits at the row indent, not the file indent, so each label
    // lands directly above its column.
    expect(header.indexOf('lines')).toBe(row.indexOf(':30'));
    expect(header.indexOf('deprecation')).toBe(row.indexOf('slash-div'));
  });

  it('collapses a long list of affected lines', () => {
    expect(formatLineList([3, 4])).toBe(':3,4');
    expect(formatLineList([3, 4, 5])).toBe(':3,4,5');
    expect(formatLineList([3, 4, 5, 6, 7])).toBe(':3,4,5 +2');
    expect(formatLineList([])).toBe(':?');
  });

  it('never prints an unknown location row for a locationless warning', () => {
    const collector = createDiagnosticsCollector();
    collector.recordWarning({ message: 'no span here' });
    collector.recordWarning({ message: 'no span here' });

    const output = renderSummary({
      snapshot: collector.snapshot(),
      durationMs: 10,
      projectDir: '/project',
      styler: plain,
    }).join('\n');

    expect(output).not.toContain('<unknown>');
    // The repeat count moves onto the message line instead of a path row.
    expect(output).toContain('no span here (×2)');
  });

  it('drops entries carrying neither a location nor a message', () => {
    const collector = createDiagnosticsCollector();
    collector.recordWarning({});

    const output = renderSummary({
      snapshot: collector.snapshot(),
      durationMs: 10,
      projectDir: '/project',
      styler: plain,
    }).join('\n');

    expect(output).toContain('! 1 warning');
    expect(output).not.toContain('<unknown>');
  });

  it('falls back to a generic label when no changed file is known', () => {
    const output = renderRebuild({
      snapshot: emptySnapshot,
      durationMs: 12,
      styler: plain,
      now: new Date(2026, 6, 25, 9, 5, 3),
    }).join('\n');

    expect(output).toBe('  09:05:03 ~ sources · rebuilt in 12 ms');
  });
});

describe('format helpers', () => {
  it('labels known platforms with their conventional casing', () => {
    expect(platformLabel('drupal')).toBe('Drupal');
    expect(platformLabel('wordpress')).toBe('WordPress');
    expect(platformLabel('none')).toBe('none');
    expect(platformLabel('eleventy')).toBe('Eleventy');
    expect(platformLabel(undefined)).toBe('none');
  });

  it('formats durations across the second boundary', () => {
    expect(formatDuration(0)).toBe('0 ms');
    expect(formatDuration(84)).toBe('84 ms');
    expect(formatDuration(999)).toBe('999 ms');
    expect(formatDuration(1420)).toBe('1.42 s');
    expect(formatDuration(-1)).toBe('0 ms');
    expect(formatDuration(Number.NaN)).toBe('0 ms');
  });

  it('pads clock components', () => {
    expect(formatClockTime(new Date(2026, 6, 25, 9, 5, 3))).toBe('09:05:03');
  });

  it('relativizes project paths and shortens outside ones', () => {
    expect(displayPath('/project/src/a.scss', '/project')).toBe('src/a.scss');
    expect(displayPath('/project/src/a.scss', '/project/')).toBe('src/a.scss');
    expect(displayPath('/elsewhere/deep/nested/tree/a.scss', '/project')).toBe(
      'nested/tree/a.scss',
    );
    expect(displayPath(undefined)).toBe('<unknown>');
  });

  it('normalizes windows separators', () => {
    expect(displayPath('C:\\project\\src\\a.scss', 'C:\\project')).toBe(
      'src/a.scss',
    );
  });

  it('appends line numbers only when known', () => {
    expect(displayLocation('/project/a.scss', 4, '/project')).toBe('a.scss:4');
    expect(displayLocation('/project/a.scss', undefined, '/project')).toBe(
      'a.scss',
    );
  });

  it('inflects counts', () => {
    expect(pluralize(1, 'error')).toBe('1 error');
    expect(pluralize(2, 'error')).toBe('2 errors');
    expect(pluralize(2, 'entry', 'entries')).toBe('2 entries');
  });

  it('resolves color support from the environment before the stream', () => {
    expect(supportsColor({ NO_COLOR: '1' }, { isTTY: true })).toBe(false);
    expect(supportsColor({ FORCE_COLOR: '1' }, { isTTY: false })).toBe(true);
    expect(supportsColor({ FORCE_COLOR: '0' }, { isTTY: true })).toBe(false);
    expect(supportsColor({}, { isTTY: true })).toBe(true);
    expect(supportsColor({}, { isTTY: false })).toBe(false);
    expect(supportsColor({}, undefined)).toBe(false);
  });

  it('detects whether block glyphs will render', () => {
    expect(supportsUnicode({ LANG: 'en_US.UTF-8' }, 'darwin')).toBe(true);
    expect(supportsUnicode({ LC_ALL: 'C.utf8' }, 'linux')).toBe(true);
    expect(supportsUnicode({ LANG: 'en_US.ISO-8859-1' }, 'linux')).toBe(false);
    expect(supportsUnicode({}, 'linux')).toBe(false);
    // A dumb or Linux console terminal cannot draw them regardless of locale.
    expect(
      supportsUnicode({ LANG: 'en_US.UTF-8', TERM: 'dumb' }, 'linux'),
    ).toBe(false);
    // Opt out explicitly.
    expect(
      supportsUnicode(
        { LANG: 'en_US.UTF-8', EMULSIFY_NO_UNICODE: '1' },
        'linux',
      ),
    ).toBe(false);
  });

  it('only trusts Windows terminals that render block glyphs correctly', () => {
    expect(supportsUnicode({ WT_SESSION: '1' }, 'win32')).toBe(true);
    expect(supportsUnicode({ TERM_PROGRAM: 'vscode' }, 'win32')).toBe(true);
    expect(supportsUnicode({ LANG: 'en_US.UTF-8' }, 'win32')).toBe(false);
  });

  it('emits ansi only when enabled', () => {
    expect(createStyler(false)('red', 'x')).toBe('x');
    expect(createStyler(true)('red', 'x')).toContain('\u001b[31m');
    expect(createStyler(true)(undefined, 'x')).toBe('x');
    expect(createStyler(true)('not-a-real-format', 'x')).toBe('x');
  });
});

describe('source glob resolution', () => {
  it('derives the migrator glob from the resolved source directory', () => {
    expect(
      resolveSourceGlob({ projectDir: '/project', srcDir: '/project/src' }),
    ).toBe('src/**/*.scss');
    expect(
      resolveSourceGlob({
        projectDir: '/project',
        srcDir: '/project/components',
      }),
    ).toBe('components/**/*.scss');
  });

  it('falls back to src when the source directory is unusable', () => {
    expect(resolveSourceGlob({})).toBe('src/**/*.scss');
    expect(resolveSourceGlob({ projectDir: '/project' })).toBe('src/**/*.scss');
    // A source directory outside the project cannot be expressed as a project
    // relative glob, so the command stays generic rather than becoming wrong.
    expect(
      resolveSourceGlob({ projectDir: '/project', srcDir: '/elsewhere/src' }),
    ).toBe('src/**/*.scss');
  });
});

describe('entry counting', () => {
  it('counts every rollup input shape', () => {
    expect(countEntries({ a: '1', b: '2' })).toBe(2);
    expect(countEntries(['a', 'b', 'c'])).toBe(3);
    expect(countEntries('single')).toBe(1);
    expect(countEntries(undefined)).toBeUndefined();
  });
});

describe('watch invocation detection', () => {
  it('detects the vite watch flags', () => {
    expect(isWatchInvocation(['node', 'vite', 'build', '--watch'])).toBe(true);
    expect(isWatchInvocation(['node', 'vite', 'build', '-w'])).toBe(true);
    expect(isWatchInvocation(['node', 'vite', 'build', '--watch=true'])).toBe(
      true,
    );
    expect(isWatchInvocation(['node', 'vite', 'build', '--watch=false'])).toBe(
      false,
    );
    expect(isWatchInvocation(['node', 'vite', 'build', '-w=false'])).toBe(
      false,
    );
  });

  it('rejects one-shot builds and malformed argv', () => {
    expect(isWatchInvocation(['node', 'vite', 'build'])).toBe(false);
    expect(isWatchInvocation(['node', 'storybook', 'build'])).toBe(false);
    expect(isWatchInvocation(undefined)).toBe(false);
  });
});
