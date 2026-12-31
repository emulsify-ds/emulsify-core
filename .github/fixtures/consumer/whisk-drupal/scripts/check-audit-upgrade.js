/** @file Migrate a split stylesheet reference after the Whisk build. */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const library = 'whisk.libraries.yml';
const from = 'dist/css/card/card.css';
const to = 'components/card/card.css';
const original = readFileSync(library, 'utf8');

function audit(status, ...flags) {
  const result = spawnSync(
    process.execPath,
    [
      process.env.npm_execpath,
      'run',
      '--silent',
      'audit',
      '--',
      '--json',
      '--fail-on',
      'error',
      ...flags,
    ],
    { encoding: 'utf8' },
  );
  assert.ifError(result.error);
  assert.equal(result.status, status, result.stdout + result.stderr);
  return JSON.parse(result.stdout);
}

assert.ok(existsSync(to), `Whisk build did not emit ${to}`);
assert.ok(!existsSync(from), `Unexpected split output at ${from}`);
const before = audit(1);
assert.deepEqual(
  before.findings
    .filter(({ severity }) => severity === 'error')
    .map(({ id, path }) => ({ id, path })),
  [{ id: 'stale-compiled-reference', path: library }],
);
assert.equal(readFileSync(library, 'utf8'), original);

const fixed = audit(0, '--fix');
assert.deepEqual(
  fixed.fixes.applied.filter(({ path }) => path === library),
  [{ path: library, line: 4, from, to }],
);
assert.equal(readFileSync(library, 'utf8'), original.replace(from, to));
assert.equal(audit(0).summary.error, 0);
