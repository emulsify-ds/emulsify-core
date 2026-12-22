/**
 * @file Entries map builder for Vite/Rollup.
 *
 * Builds a keyed input map (for `build.rollupOptions.input`) where the map key
 * encodes the final folder inside the Vite outDir (default `dist/`).
 *
 * Named and fallback global roots emit styles and scripts side by side.
 * Component entries keep their platform buckets or Drupal staging paths.
 * Storybook-only entries use storybook/<root>/<path>.
 */

import fs from 'fs';
import { basename, resolve } from 'path';
import {
  compiledAssetOutputPath,
  resolveProjectStructure,
} from './project-structure.js';
import { createSourceFileIndex } from './plugins/assets/source-file-index.js';
import { replaceLastSlash, toPosixPath } from './utils/paths.js';

export { replaceLastSlash, toPosixPath };

/** Vite adds the CSS extension before dropping the entry's collision suffix. */
export const cssAssetFileName = (file) => file.replace(/__style(?=\.css$)/, '');

/** Preserve valid directory and file names without allowing path traversal. */
export const sanitizePath = (key) =>
  key.split('/').some((segment) => ['.', '..', ''].includes(segment))
    ? ''
    : key;

/**
 * @typedef {Object} BuildContext
 * @property {string} projectDir
 * @property {string} srcDir
 * @property {boolean} srcExists
 * @property {boolean} isDrupal - kept for downstream logic parity
 * @property {boolean} SDC
 * @property {boolean} structureOverrides
 * @property {string[]} [structureRoots]
 * @property {object} [sourceFileIndex]
 */

/* -------------------------------------------------------------------------- */
/* Utilities                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Safe map setter that avoids prototype pollution keys.
 * @param {Record<string,string>} map
 * @param {string} key
 * @param {string} value
 */
function safeSetKey(map, key, value) {
  const forbidden = ['__proto__', 'prototype', 'constructor'];
  if (!key || forbidden.some((bad) => key.includes(bad))) return;
  map[key] = value;
}

/** Return an absolute path from a source index entry or string. */
const entryPath = (entry) =>
  typeof entry === 'string' ? entry : entry.absPath;

/**
 * Determine whether a file should be compiled as a JS entry.
 *
 * Authoring-only siblings never become build entries: stories, documentation
 * modules, component metadata, pre-minified bundles, and tests.
 */
const isJavaScriptEntry = (filePath) =>
  /\.jsx?$/.test(filePath) &&
  !/\.(stories|docs?|component|min|test)\.jsx?$/.test(filePath);

/**
 * Build the Rollup/Vite input map. Entry keys are relative to outDir and
 * omit extensions. Stylesheets can use a temporary __style suffix.
 *
 * @param {BuildContext} ctx
 * @returns {Record<string, string>}
 */
export function buildInputs(ctx) {
  const structure = ctx.projectStructure || resolveProjectStructure(ctx);
  const sourceFileIndex =
    ctx.sourceFileIndex || createSourceFileIndex(structure);

  /** @type {Record<string, string>} */
  const inputs = {};

  /**
   * Add a key/file pair into the inputs map safely (sanitized + POSIX).
   * @param {string|null} key
   * @param {string} abs
   */
  const add = (key, abs) => {
    if (!key) return;
    safeSetKey(inputs, sanitizePath(toPosixPath(key)), abs);
  };

  for (const entry of sourceFileIndex.all()) {
    const file = entryPath(entry);
    if (isJavaScriptEntry(file)) {
      add(compiledAssetOutputPath(file, 'js', structure, ctx), file);
    } else if (file.endsWith('.scss') && !basename(file).startsWith('_')) {
      add(compiledAssetOutputPath(file, 'css', structure, ctx), file);
    }
  }

  return inputs;
}

/**
 * Convenience wrapper that infers `srcDir` and returns an inputs map.
 * @param {string} projectDir
 * @param {boolean} [isDrupal=false]
 * @param {boolean} [SDC=false]
 * @returns {Record<string,string>}
 */
export function buildInputsFromProject(
  projectDir,
  isDrupal = false,
  SDC = false,
) {
  const srcPath = resolve(projectDir, 'src');
  const srcExists = fs.existsSync(srcPath);
  const srcDir = srcExists ? srcPath : resolve(projectDir, 'components');

  const ctx = {
    projectDir,
    srcDir,
    srcExists,
    isDrupal,
    SDC,
    structureOverrides: false,
    structureRoots: [],
  };
  return buildInputs(ctx);
}
