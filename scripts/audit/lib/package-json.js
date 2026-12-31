/**
 * @file Package manifest helpers for the project audit.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseExpression } from '@babel/parser';
import { isAuditFixTargetWritable } from '../fix.js';
import { staticPropertyName } from './story-ast.js';

export const dependencySections = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

/** Parse JSON with source positions so fixes replace only the declared values. */
export function readPackageManifest({ projectDir, sourceRoots }) {
  const filePath = resolve(projectDir, 'package.json');
  let source;
  let manifest;
  try {
    source = readFileSync(filePath, 'utf8');
    JSON.parse(source.replace(/^\uFEFF/u, ''));
    manifest = parseExpression(source);
  } catch (error) {
    return error.code === 'ENOENT' ? { sections: new Map() } : undefined;
  }
  if (manifest.type !== 'ObjectExpression') return undefined;

  const sections = new Map(
    manifest.properties.map((property) => [
      staticPropertyName(property),
      property.value,
    ]),
  );
  let writable;
  function replaceValue({ start, end }, value, followUp) {
    writable ??= isAuditFixTargetWritable(filePath, {
      projectDir,
      sourceRoots,
    });
    if (!writable) return {};
    return {
      fix: {
        filePath,
        start,
        end,
        original: source.slice(start, end),
        replacement: JSON.stringify(value),
        ...(followUp && { followUp }),
      },
    };
  }
  return { filePath, sections, replaceValue };
}

/**
 * Determine whether a package manifest depends on Emulsify Core.
 *
 * @param {object} packageJson - Parsed package.json.
 * @returns {boolean} TRUE when package.json is Core or consumes Core.
 */
export function packageUsesEmulsifyCore(packageJson = {}) {
  if (packageJson.name === '@emulsify/core') {
    return true;
  }

  return dependencySections.some((section) =>
    Object.prototype.hasOwnProperty.call(
      packageJson[section] || {},
      '@emulsify/core',
    ),
  );
}

/**
 * Determine whether a package manifest is Emulsify Core itself.
 *
 * @param {object} packageJson - Parsed package.json.
 * @returns {boolean} TRUE when package.json is Core.
 */
export function packageIsEmulsifyCore(packageJson = {}) {
  return packageJson.name === '@emulsify/core';
}
