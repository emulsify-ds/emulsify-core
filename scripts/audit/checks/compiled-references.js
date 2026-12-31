/** @file Check Drupal and WordPress references to compiled theme files. */

import { basename, resolve } from 'node:path';
import { coreDocsUrl } from '../../../src/docs-url.js';
import { safeExists } from '../../../config/vite/utils/fs-safe.js';
import { createAuditFixTargetChecker } from '../fix.js';
import { compiledOutputs } from '../lib/compiled-outputs.js';
import { compiledReferences } from '../lib/compiled-references.js';
import {
  cachedReadFile,
  collectProjectFiles,
  safeIsDirectory,
} from '../lib/files.js';
import { makeFinding } from '../lib/findings.js';

const docs = coreDocsUrl('migration-5x.md#update-library-paths');

function checkReference(path, outputs, projectDir, built) {
  const current = outputs.current.has(path);
  const matches = outputs.previous.get(path);
  const excluded = outputs.excluded.get(path);
  const missing = built && !safeExists(resolve(projectDir, path));
  if (current && !missing) return;
  if (!missing && !matches && !excluded) return;
  const details = [];
  if (excluded)
    details.push('Read from source only: ' + [...excluded].join(', '));
  if (current)
    details.push(
      'Rebuild the project and check the deployment of ' + path + '.',
    );
  else if (matches)
    details.push('Expected output: ' + [...matches].sort().join(', '));
  else if (!excluded) {
    const similar = outputs.byName.get(basename(path));
    details.push(
      similar
        ? 'Check similarly named outputs: ' + [...similar].sort().join(', ')
        : 'No matching build entry. Check the source or remove this reference.',
    );
  }
  return {
    message:
      current || (!matches && !excluded)
        ? 'Referenced file is missing from the build: ' + path
        : 'Core 5 no longer writes ' + path + '.',
    details,
    replacement:
      !current && !excluded && matches?.size === 1
        ? [...matches][0]
        : undefined,
  };
}

// Two old keys can converge on one output. Rewriting either when the other
// already exists (or both are proposed) would create an invalid YAML mapping.
function conflictingKeys(pending) {
  const proposed = new Map();
  const conflicts = new Set();
  for (const { ref, change } of pending) {
    if (!ref.keys || !change.replacement) continue;
    const key = ref.key.replace(ref.path, () => change.replacement);
    const identity = JSON.stringify([ref.mapping, key]);
    if (ref.keys.includes(key)) conflicts.add(ref);
    if (proposed.has(identity)) {
      conflicts.add(ref);
      conflicts.add(proposed.get(identity));
    }
    proposed.set(identity, ref);
  }
  return conflicts;
}

/** Resolve output paths lazily so projects with no references pay no extra source walk. */
export function auditCompiledReferences(context) {
  const { projectDir, env, error, configExists } = context;
  if (error || env.projectConfigError || !configExists) return [];
  const files = collectProjectFiles(projectDir, [
    '**/*.libraries.yml',
    '**/*.info.yml',
    '**/*.php',
  ]);
  const built = safeIsDirectory(resolve(projectDir, 'dist'));
  const canFix = createAuditFixTargetChecker(context);
  let outputs;
  return files.flatMap((filePath) => {
    const source = cachedReadFile(filePath);
    const pending = [];
    for (const ref of compiledReferences(filePath, source)) {
      outputs ??= compiledOutputs(env);
      const change = checkReference(ref.path, outputs, projectDir, built);
      if (change) pending.push({ ref, change });
    }
    if (!pending.length) return [];
    const conflicts = conflictingKeys(pending);
    const writable = canFix(filePath);
    return pending.map(({ ref, change }) => {
      const { start, end, line, path: original } = ref;
      const { message, details, replacement } = change;
      if (conflicts.has(ref))
        details.push('Merge duplicate YAML keys manually.');
      // A restored quote, PHP interpolation or YAML delimiter can change
      // the enclosing literal. Leave those edits to the project author.
      const literal = replacement && /^[\p{L}\p{N}_.@/~-]+$/u.test(replacement);
      if (replacement && !literal)
        details.push('Check quoting and escaping manually.');
      const fixable = literal && writable && !ref.unsafe && !conflicts.has(ref);
      return makeFinding({
        id: 'stale-compiled-reference',
        severity: 'error',
        filePath,
        line,
        message,
        details,
        docs,
        ...(fixable && {
          fix: {
            filePath,
            start,
            end,
            original,
            replacement,
            recheck: built && !safeExists(resolve(projectDir, replacement)),
          },
        }),
      });
    });
  });
}
