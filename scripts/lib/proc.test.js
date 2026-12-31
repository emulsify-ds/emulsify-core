/**
 * @file Tests for shared process helpers.
 */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parseNpmPackOutput, run, runNpm } from './proc.js';

const require = createRequire(import.meta.url);

describe('script process helpers', () => {
  it('returns stdout in exec mode', () => {
    const stdout = run(
      process.execPath,
      ['--eval', 'process.stdout.write("exec-output")'],
      { mode: 'exec' },
    );

    expect(stdout).toBe('exec-output');
  });

  it('returns the spawn result by default', () => {
    const result = run(process.execPath, [
      '--eval',
      'process.stdout.write("spawn-output")',
    ]);

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('spawn-output');
  });

  it('runs the locked npm CLI without an npm launcher on PATH', () => {
    const stdout = runNpm(['--version'], {
      env: { ...process.env, PATH: '' },
      mode: 'exec',
    });

    const manifest = require.resolve('npm/package.json');
    expect(stdout.trim()).toBe(
      JSON.parse(readFileSync(manifest, 'utf8')).version,
    );
  });

  it('throws a caller-provided message when a spawn exits non-zero', () => {
    expect(() =>
      run(process.execPath, ['--eval', 'process.exit(7)'], {
        failureMessage: ({ status }) => `custom exit ${status}`,
      }),
    ).toThrow('custom exit 7');
  });
});

describe('npm pack output', () => {
  const pack = {
    filename: 'emulsify-core-5.0.0.tgz',
    files: [{ path: 'package.json' }],
  };

  it.each([[[pack]], [{ '@emulsify/core': pack }]])(
    'reads the package manifest from %j',
    (result) => {
      expect(parseNpmPackOutput(JSON.stringify(result))).toEqual(pack);
    },
  );

  it('rejects a result without a package manifest', () => {
    expect(() => parseNpmPackOutput('{}')).toThrow(
      'npm pack --json did not return a package manifest.',
    );
  });
});
