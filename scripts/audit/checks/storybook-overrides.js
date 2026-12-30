/**
 * @file Detect ignored Storybook override exports and offer safe opt-in fixes.
 */

import { resolve } from 'node:path';

import { coreDocsUrl } from '../../../src/docs-url.js';
import { previewAnnotationNames } from '../../../src/storybook/preview-parameters.js';

import {
  STORYBOOK_OVERRIDE_PATHS,
  createAuditFixTargetChecker,
} from '../fix.js';
import { cachedReadFile } from '../lib/files.js';
import { makeFinding } from '../lib/findings.js';
import { moduleBody, parseStoryModule } from '../lib/story-ast.js';

const docs = coreDocsUrl('extension-points.md');
const overrides = {
  preview: {
    legacy: 'overrideParams',
    supported: ['parameters', 'default', ...previewAnnotationNames],
    advice: 'Rename it to parameters.',
  },
  main: {
    legacy: 'configOverrides',
    supported: ['default', 'extendConfig', 'replaceAddons'],
    advice: 'Export it as the default export.',
  },
};

/**
 * Collect binding identifiers declared by an exported variable pattern.
 *
 * @param {object} pattern - Babel binding pattern.
 * @returns {object[]} Babel identifier nodes.
 */
function bindingIdentifiers(pattern) {
  switch (pattern?.type) {
    case 'Identifier':
      return [pattern];
    case 'AssignmentPattern':
      return bindingIdentifiers(pattern.left);
    case 'RestElement':
      return bindingIdentifiers(pattern.argument);
    case 'ArrayPattern':
      return pattern.elements.flatMap(bindingIdentifiers);
    case 'ObjectPattern':
      return pattern.properties.flatMap((property) =>
        bindingIdentifiers(property.value || property),
      );
    default:
      return [];
  }
}

/**
 * Find named exports, retaining direct variable declarations for possible edits.
 *
 * @param {object} ast - Parsed override module.
 * @returns {object[]} Exports with source locations.
 */
function collectExports(ast) {
  return moduleBody(ast).flatMap((statement) => {
    if (statement.type === 'ExportDefaultDeclaration') {
      return [{ name: 'default', node: statement }];
    }
    if (statement.type !== 'ExportNamedDeclaration') return [];

    const { declaration, specifiers } = statement;
    if (declaration?.type === 'VariableDeclaration') {
      return declaration.declarations.flatMap((declarator) =>
        bindingIdentifiers(declarator.id).map((node) => ({
          name: node.name,
          node,
          declaration,
          declarator,
        })),
      );
    }
    if (declaration?.id) {
      return [{ name: declaration.id.name, node: declaration.id }];
    }
    return specifiers.map(({ exported }) => ({
      name: exported.name ?? exported.value,
      node: exported,
    }));
  });
}

/**
 * Build a source range for a direct legacy constant export, when safe.
 *
 * @param {object} options - Parsed module, source, and legacy export.
 * @returns {object|undefined} Single source replacement, if unambiguous.
 */
function legacyEdit({ ast, source, filePath, legacyExport, kind }) {
  const { name, declaration, declarator, node } = legacyExport;
  if (
    declaration?.kind !== 'const' ||
    declarator.id !== node ||
    !declarator.init ||
    ast.errors.length ||
    ast.tokens.filter(
      (token) => token.type.label === 'name' && token.value === name,
    ).length !== 1
  ) {
    return undefined;
  }

  let { start, end } = node;
  let replacement = 'parameters';
  if (kind === 'preview') {
    if (
      ast.tokens.some(
        (token) => token.type.label === 'name' && token.value === replacement,
      )
    ) {
      return undefined;
    }
  } else {
    // Leave separate declarators and expression-local names intact. A named
    // function or class at the start of a default export becomes a declaration.
    const { init } = declarator;
    if (
      declaration.declarations.length !== 1 ||
      (['FunctionExpression', 'ClassExpression'].includes(init.type) &&
        init.id &&
        !init.extra?.parenthesized)
    ) {
      return undefined;
    }
    const introducer = ast.tokens.find(
      (token) => token.start === declaration.start,
    );
    const assignment = ast.tokens.find(
      (token) => token.start >= node.end && token.type.label,
    );
    if (assignment?.type.label !== '=') return undefined;

    const trivia = [
      source.slice(introducer.end, node.start),
      source.slice(node.end, assignment.start),
    ]
      .filter((text) => text.trim())
      .join('');
    start = declaration.start;
    end = assignment.end;
    replacement = `default${trivia}`;
  }

  // A default declaration has different grammar from a variable initializer.
  const candidate = source.slice(0, start) + replacement + source.slice(end);
  const parsed = parseStoryModule(candidate, filePath);
  if (!parsed || parsed.ast.errors.length) return undefined;

  return {
    filePath,
    start,
    end,
    original: source.slice(start, end),
    replacement,
  };
}

/**
 * Report a legacy export or an unsupported export-only override.
 *
 * @param {{projectDir: string, sourceRoots?: string[]}} context - Audit context.
 * @returns {object[]} Ignored override findings.
 */
export function auditStorybookOverrides({ projectDir, sourceRoots }) {
  const canFix = createAuditFixTargetChecker({ projectDir, sourceRoots });

  return Object.entries(overrides).flatMap(([kind, rule]) => {
    const filePath = resolve(projectDir, STORYBOOK_OVERRIDE_PATHS[kind]);
    const source = cachedReadFile(filePath);
    if (!source) return [];
    const parsed = parseStoryModule(source, filePath, { tokens: true });
    if (!parsed) return [];

    const { ast } = parsed;
    const exports = collectExports(ast);
    const legacyExport = exports.find(({ name }) => name === rule.legacy);
    const supported = exports.some(({ name }) => rule.supported.includes(name));
    // A star re-export can supply a supported named export from another file.
    const starExport = moduleBody(ast).some(
      ({ type }) => type === 'ExportAllDeclaration',
    );

    if (!legacyExport && (supported || starExport || !exports.length))
      return [];

    const conflicts = exports.some(
      ({ name }) =>
        name === 'default' || (kind === 'preview' && name === 'parameters'),
    );
    const fix =
      legacyExport && !conflicts && !starExport && canFix(filePath)
        ? legacyEdit({ ast, source, filePath, legacyExport, kind })
        : undefined;

    return [
      makeFinding({
        id: 'ignored-storybook-override-export',
        severity: 'warn',
        filePath,
        line: (legacyExport || exports[0]).node.loc.start.line,
        message: legacyExport
          ? `Storybook ignores the ${rule.legacy} export. ${rule.advice} Applying this change makes the settings take effect, so review them first.`
          : `Storybook ignores these exports: ${exports.map(({ name }) => name).join(', ')}. Supported exports are ${rule.supported.join(', ')}.`,
        docs,
        ...(fix && { fix }),
      }),
    ];
  });
}
