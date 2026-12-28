/** @file Verify Storybook startup output and cache handling without launching a server. */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  parseStartupTimings,
  resetStartupCaches,
  summarizeStartupSamples,
} from './storybook-startup.mjs';

it('reads millisecond timings from both Storybook CLI styles', () => {
  expect(
    parseStartupTimings(
      'Storybook ready!\ninfo 304 ms for manager and 120 ms for preview\n',
    ),
  ).toEqual({ managerMs: 304, previewMs: 120 });
  expect(
    parseStartupTimings(
      '│  \u001B[4m662 ms\u001B[24m for manager and \u001B[4m424 ms\u001B[24m for preview\n',
    ),
  ).toEqual({ managerMs: 662, previewMs: 424 });
});

it('normalizes pretty-hrtime output from submillisecond through minute timings', () => {
  expect(
    parseStartupTimings('1 min 2.5 s for manager and 500 μs for preview'),
  ).toEqual({
    managerMs: 62500,
    previewMs: 0.5,
  });
  expect(
    parseStartupTimings('819 ns for manager and 1.25 s for preview'),
  ).toEqual({
    managerMs: 0.000819,
    previewMs: 1250,
  });
});

it.each([
  ['  ✓ ready · manager 325 ms · preview 266 ms', 325, 266],
  [
    '  \u001B[33m! ready\u001B[0m · manager 1.04 s · preview 340 ms · port 6006 in use, using 6007',
    1040,
    340,
  ],
])('reads Core ready timings (case %#)', (line, managerMs, previewMs) => {
  expect(parseStartupTimings(line)).toEqual({ managerMs, previewMs });
});

it('still reads the earlier Core ready headline for comparisons', () => {
  expect(
    parseStartupTimings(
      '  ✓ storybook ready · manager 1.04s · preview 340ms\n',
    ),
  ).toEqual({ managerMs: 1040, previewMs: 340 });
  expect(
    parseStartupTimings(
      '  \u001B[33m! storybook ready\u001B[0m · manager 62.30s · preview 500ms · port 6006 in use, using 6007\n',
    ),
  ).toEqual({ managerMs: 62300, previewMs: 500 });
});

it('rejects incomplete timing and smoke-test success without metrics', () => {
  expect(parseStartupTimings('  ✓ ready · manager 325 ms')).toBeNull();
  expect(
    parseStartupTimings('  ✓ build ready · manager 325 ms · preview 266 ms'),
  ).toBeNull();
  expect(parseStartupTimings('101 ms for manager\n')).toBeNull();
  expect(parseStartupTimings('Smoke tests passed, exiting.\n')).toBeNull();
});

it('summarizes each metric independently and keeps the observed bounds', () => {
  expect(
    summarizeStartupSamples([
      { managerMs: 12, previewMs: 7, wallMs: 200 },
      { managerMs: 5, previewMs: 9, wallMs: 300 },
      { managerMs: 6, previewMs: 3, wallMs: 160 },
    ]),
  ).toEqual({
    managerMs: { median: 6, min: 5, max: 12 },
    previewMs: { median: 7, min: 3, max: 9 },
    wallMs: { median: 200, min: 160, max: 300 },
  });
});

describe('cold starts', () => {
  let scratch;

  beforeEach(() => {
    scratch = mkdtempSync(join(tmpdir(), 'emulsify-startup-test-'));
  });

  afterEach(() => {
    rmSync(scratch, { force: true, recursive: true });
  });

  function write(path) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, 'marker');
  }

  it('clears only local Storybook and Vite caches', () => {
    const cacheDir = join(scratch, 'node_modules/.cache');
    const storybook = join(cacheDir, 'storybook/version/sb-vite/cache');
    const vite = join(cacheDir, 'vite/cache');
    const unrelated = join(cacheDir, 'other/cache');
    const adjacent = join(cacheDir, '../.vite/cache');
    [storybook, vite, unrelated, adjacent].forEach(write);

    resetStartupCaches(scratch);
    resetStartupCaches(scratch);

    expect(existsSync(storybook)).toBe(false);
    expect(existsSync(vite)).toBe(false);
    expect(readFileSync(unrelated, 'utf8')).toBe('marker');
    expect(readFileSync(adjacent, 'utf8')).toBe('marker');
  });

  it('refuses to follow shared caches before deleting any contents', () => {
    const project = join(scratch, 'project');
    const cacheDir = join(project, 'node_modules/.cache');
    const marker = join(scratch, 'shared/marker');
    write(marker);
    const storybook = join(cacheDir, 'storybook/cache');
    write(storybook);
    symlinkSync(dirname(marker), join(cacheDir, 'vite'), 'junction');

    expect(() => resetStartupCaches(project)).toThrow(
      'Expected a real local directory',
    );
    expect(readFileSync(storybook, 'utf8')).toBe('marker');
    expect(readFileSync(marker, 'utf8')).toBe('marker');
  });
});
