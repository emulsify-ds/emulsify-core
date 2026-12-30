/**
 * @file Twig reference audit check.
 */

import { resolve } from 'node:path';
import { coreDocsUrl } from '../../../src/docs-url.js';
import { makeFinding } from '../lib/findings.js';
import { cachedReadFile } from '../lib/files.js';
import {
  findTwigReferenceCalls,
  findTwigNamespaceReferences,
  resolvesTwigReference,
} from '../lib/twig.js';

/**
 * Audit Twig namespace and include/source resolution.
 *
 * @param {object} context - Audit context.
 * @returns {object[]} Findings.
 */
export function auditTwigReferences(context) {
  const { env, projectDir, twigFiles } = context;
  const namespaceRoots = env.namespaceRoots || {};
  const knownNamespaces = new Set([...Object.keys(namespaceRoots), 'assets']);
  const findings = [];
  const seen = new Set();
  const componentGroupRootsCache = new Map();

  for (const twigFile of twigFiles) {
    const source = cachedReadFile(twigFile);

    for (const ref of findTwigNamespaceReferences(source)) {
      if (knownNamespaces.has(ref.namespace)) continue;

      const key = `${twigFile}:${ref.line}:unknown:${ref.namespace}`;
      if (seen.has(key)) continue;
      seen.add(key);

      findings.push(
        makeFinding({
          id: 'unknown-twig-namespace',
          severity: 'warn',
          filePath: twigFile,
          line: ref.line,
          message: `Twig namespace "@${ref.namespace}" is not configured in the normalized project structure.`,
          docs: coreDocsUrl('project-structure.md#twig-namespace-roots'),
        }),
      );
    }

    for (const call of findTwigReferenceCalls(source)) {
      // Optional or uncertain calls cannot establish a required missing target.
      if (call.ignoreMissing !== false || call.hasDynamicCandidates) continue;
      const resolved = call.candidates.some(
        ({ value }) =>
          value !== '' &&
          resolvesTwigReference(value, twigFile, env, componentGroupRootsCache),
      );
      if (!resolved) {
        const description = call.isFallbackArray
          ? `fallback candidates ${JSON.stringify(call.candidates.map(({ value }) => value))}`
          : `reference "${call.candidates[0].value}"`;
        findings.push(
          makeFinding({
            id: 'unresolved-twig-reference',
            severity: 'warn',
            filePath: twigFile,
            line: call.line,
            message: `${call.type}() ${description} could not be resolved from the normalized Twig roots.`,
            docs: coreDocsUrl('storybook.md#include'),
          }),
        );
      }
    }
  }

  return findings.map((finding) => ({
    ...finding,
    filePath: finding.filePath || resolve(projectDir, 'project.emulsify.json'),
  }));
}
