/**
 * @file Ownership and cleanup for declared Drupal SDC output, compatible with 4.6.1.
 */

import { createHash, randomUUID } from 'node:crypto';
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

export const SDC_STATE_FILE = '.emulsify-sdc-copies.json';
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

function lstat(path) {
  return lstatSync(path, { throwIfNoEntry: false });
}

function pathParts(name) {
  const parts = name.split('/');
  if (
    name.includes('\\') ||
    parts.some((part) => !part || part === '..' || part === '.') ||
    parts[0] === SDC_STATE_FILE
  ) {
    throw new Error(`Invalid Drupal SDC output path "${name}".`);
  }
  return parts;
}

// Inspect each directory without following symlinks, including any planted at
// a component path on a later build. Also treat non-file leaves as protected.
export function safeSdcPath(root, name) {
  const parts = pathParts(name);
  let path = root;
  for (const [index, part] of parts.entries()) {
    path = join(path, part);
    const stat = lstat(path);
    if (!stat) return join(root, ...parts);
    const supported =
      index === parts.length - 1 ? stat.isFile() : stat.isDirectory();
    if (!supported) return null;
  }
  return path;
}

function destination(root, name) {
  const path = safeSdcPath(root, name);
  if (!path) return null;
  return {
    path,
    fingerprint: lstat(path) ? digest(readFileSync(path)) : undefined,
  };
}

function readState(root) {
  const file = join(root, SDC_STATE_FILE);
  const stat = lstat(file);
  if (!stat) return new Map();
  if (!stat.isFile())
    throw new Error(`Drupal SDC cannot use ${file} as an output record.`);
  const state = JSON.parse(readFileSync(file, 'utf8'));
  if (
    state?.version !== 1 ||
    !state.files ||
    typeof state.files !== 'object' ||
    Array.isArray(state.files)
  ) {
    throw new Error(`Unrecognized Drupal SDC output record: ${file}.`);
  }
  const files = new Map(Object.entries(state.files));
  for (const [name, hashes] of files) {
    pathParts(name);
    if (
      !Array.isArray(hashes) ||
      !hashes.length ||
      hashes.some(
        (hash) => typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash),
      )
    ) {
      throw new Error(`Invalid Drupal SDC output record: ${file}.`);
    }
  }
  return files;
}

function writeAtomic(path, contents) {
  mkdirSync(dirname(path), { recursive: true });
  const temp = join(dirname(path), `.emulsify-sdc-${randomUUID()}.tmp`);
  try {
    writeFileSync(temp, contents, { flag: 'wx' });
    renameSync(temp, path);
  } finally {
    if (lstat(temp)) unlinkSync(temp);
  }
}

function writeState(root, files) {
  writeAtomic(
    join(root, SDC_STATE_FILE),
    JSON.stringify({ version: 1, files: Object.fromEntries(files) }) + '\n',
  );
}

function removeOwnedFile(root, name, hashes) {
  const output = destination(root, name);
  if (!output || !hashes.includes(output.fingerprint)) return;
  unlinkSync(output.path);
  let folder = dirname(output.path);
  while (folder !== root) {
    try {
      rmdirSync(folder);
    } catch (error) {
      if (
        error.code !== 'ENOENT' &&
        error.code !== 'ENOTEMPTY' &&
        error.code !== 'EEXIST'
      )
        throw error;
      break;
    }
    folder = dirname(folder);
  }
}

/**
 * Keep the 4.6.1 ownership record while publishing the single Core 5 copy.
 * Staged assets stay on disk. Only rebased maps need replacement contents.
 */
export function syncSdcCopies(
  root,
  copies,
  { unchangedOutputs, publish, warn },
) {
  const previous = readState(root);
  // Watch builds omit identical assets and templates from the staging tree.
  const owned = new Map(
    [...previous].filter(
      ([name]) =>
        !copies.has(name) && unchangedOutputs.has('components/' + name),
    ),
  );
  const pending = new Map(previous);
  const writes = new Map();
  for (const [name, file] of copies) {
    const output = destination(root, name);
    const fingerprint = digest(file.contents ?? readFileSync(file.source));
    const oldHashes = previous.get(name) || [];
    if (
      !output ||
      (output.fingerprint && !oldHashes.includes(output.fingerprint))
    ) {
      if (output?.fingerprint !== fingerprint)
        warn(
          `Keeping existing Drupal SDC output at ./components/${name}. Move it to let Core generate that file.`,
        );
      continue;
    }
    owned.set(name, [fingerprint]);
    if (output.fingerprint === fingerprint) continue;
    pending.set(name, [...new Set([...oldHashes, fingerprint])]);
    writes.set(output.path, file);
  }

  const removals = [...previous].filter(
    ([name]) => !copies.has(name) && !owned.has(name),
  );
  if (writes.size) {
    // Record both possible versions before replacing a file so an interrupted
    // build can still recognize any bytes it successfully wrote.
    writeState(root, pending);
    for (const [path, file] of writes) publish(file, path);
  }
  for (const [name, hashes] of removals) removeOwnedFile(root, name, hashes);
  if (
    writes.size ||
    previous.size !== owned.size ||
    [...owned].some(
      ([name, hashes]) =>
        previous.get(name) !== hashes &&
        (previous.get(name)?.length !== 1 ||
          previous.get(name)[0] !== hashes[0]),
    )
  )
    writeState(root, owned);
  return owned;
}

/** Clean paths for authored files removed during a watch session. */
export function pruneSdcCopies(root, shouldRemove) {
  const files = readState(root);
  let changed = false;
  for (const [name, hashes] of files) {
    if (!shouldRemove('components/' + name)) continue;
    removeOwnedFile(root, name, hashes);
    files.delete(name);
    changed = true;
  }
  if (changed) writeState(root, files);
}
