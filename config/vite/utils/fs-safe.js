/**
 * @file Safe filesystem helpers for Vite config and scripts.
 */

import { existsSync, readFileSync, realpathSync, statSync } from 'fs';

/**
 * Determine whether a path exists without throwing on inaccessible files.
 *
 * @param {string} filePath - Absolute or relative filesystem path.
 * @returns {boolean} TRUE when the path exists.
 */
export function safeExists(filePath) {
  try {
    return existsSync(filePath);
  } catch {
    return false;
  }
}

/**
 * Read a file without throwing when it is missing or inaccessible.
 *
 * @param {string} filePath - Absolute or relative filesystem path.
 * @param {BufferEncoding} [encoding='utf8'] - File encoding.
 * @returns {string} File contents, or an empty string when unavailable.
 */
export function safeReadFile(filePath, encoding = 'utf8') {
  try {
    return readFileSync(filePath, encoding);
  } catch {
    return '';
  }
}

/**
 * Read and parse a JSON file without throwing.
 *
 * Missing files return an empty object. Read or parse failures return the
 * error for callers that report diagnostics.
 *
 * @param {string} filePath - Absolute or relative JSON file path.
 * @returns {{data?: *, error?: Error}} Parsed data or the error.
 */
export function safeReadJson(filePath) {
  try {
    return { data: JSON.parse(readFileSync(filePath, 'utf8')) };
  } catch (error) {
    return error.code === 'ENOENT' ? {} : { error };
  }
}

/**
 * Return the first existing path from a candidate list.
 *
 * @param {string[]} candidates - Candidate filesystem paths.
 * @returns {string|undefined} First existing path, when found.
 */
export function firstExistingPath(candidates = []) {
  return candidates.filter(Boolean).find((candidate) => safeExists(candidate));
}

/**
 * Return the first candidate that is a regular file.
 *
 * `statSync()` intentionally follows symlinks so a symlink to a file remains a
 * valid asset reference while a directory with a file-like name does not.
 *
 * @param {string[]} candidates - Candidate filesystem paths.
 * @returns {string|undefined} First file path, when found.
 */
export function firstExistingFile(candidates = []) {
  return candidates.filter(Boolean).find((candidate) => {
    try {
      return statSync(candidate).isFile();
    } catch {
      return false;
    }
  });
}

/**
 * Resolve symlinks without throwing on missing or inaccessible paths.
 *
 * Used to tell "two asset roots that overlap" apart from "two different files
 * with the same name", so an overlapping root configuration is not mistaken for
 * an ambiguous asset reference.
 *
 * @param {string} filePath - Absolute or relative filesystem path.
 * @returns {string} Canonical path, or the input path when unavailable.
 */
export function safeRealPath(filePath) {
  try {
    return realpathSync(filePath);
  } catch {
    return filePath;
  }
}
