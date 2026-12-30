/**
 * @file Test utilities for audit modules.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import core from '../../package.json' with { type: 'json' };

// Keep release bumps out of snapshots. A branch or a different version
// stays visible and fails the comparison.
const docsPrefix = `https://github.com/emulsify-ds/emulsify-core/blob/v${core.version}/docs/`;
expect.addSnapshotSerializer({
  test: (value) => typeof value === 'string' && value.includes(docsPrefix),
  print: (value, serialize) =>
    serialize(
      value.replaceAll(
        docsPrefix,
        'https://github.com/emulsify-ds/emulsify-core/blob/v<core-version>/docs/',
      ),
    ),
});

export function makeTempProject() {
  return mkdtempSync(join(tmpdir(), 'emulsify-audit-'));
}

export function removeTempProject(projectDir) {
  rmSync(projectDir, { recursive: true, force: true });
}

export function writeFile(projectDir, relPath, contents = '') {
  const filePath = join(projectDir, relPath);
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, contents);
  return filePath;
}
