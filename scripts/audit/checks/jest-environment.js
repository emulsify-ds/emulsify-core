/** @file Detect legacy jsdom environment names in authored Jest configs. */

import { resolve } from 'node:path';
import { parse, parseExpression } from '@babel/parser';
import { coreDocsUrl } from '../../../src/docs-url.js';
import { createAuditFixTargetChecker, JEST_CONFIG_PATHS } from '../fix.js';
import { cachedReadFile } from '../lib/files.js';
import { makeFinding } from '../lib/findings.js';
import {
  collectModuleDeclarations,
  moduleBody,
  nodeLine,
  readStaticProperty,
  resolveModuleValue,
  staticPropertyName,
  unwrapExpression,
} from '../lib/story-ast.js';

const legacyEnvironments = new Set(['jsdom', 'jest-environment-jsdom']);
const coreEnvironment = '@emulsify/core/jest-environment-jsdom';
const docs = coreDocsUrl('migration-5x.md#update-your-jest-environment');

function isModuleExports(node) {
  return (
    node?.type === 'MemberExpression' &&
    node.object.type === 'Identifier' &&
    node.object.name === 'module' &&
    staticPropertyName(node) === 'exports'
  );
}

/** Find static default exports without executing a project's Jest config. */
function readConfigs(source, relativePath) {
  try {
    if (relativePath.endsWith('.json')) {
      JSON.parse(source.replace(/^\uFEFF/u, ''));
      const declarations = new Map();
      const expression = parseExpression(source);
      const config =
        relativePath === 'package.json'
          ? readStaticProperty(expression, 'jest', declarations).node
          : expression;
      return { configs: [config], declarations };
    }

    const ast = parse(source, {
      sourceType: 'unambiguous',
      plugins: /\.[cm]?ts$/u.test(relativePath) ? ['typescript'] : [],
    });
    const declarations = collectModuleDeclarations(ast);
    const configs = moduleBody(ast).flatMap((statement) => {
      if (statement.type === 'ExportDefaultDeclaration')
        return [statement.declaration];
      const assignment = statement.expression;
      return assignment?.type === 'AssignmentExpression' &&
        assignment.operator === '=' &&
        isModuleExports(assignment.left)
        ? [assignment.right]
        : [];
    });
    return { configs, declarations };
  } catch {
    return { configs: [], declarations: new Map() };
  }
}

function environmentsIn(config, declarations) {
  const value = resolveModuleValue(config, declarations);
  const object = value?.type === 'ArrowFunctionExpression' ? value.body : value;
  const projects = resolveModuleValue(
    readStaticProperty(object, 'projects', declarations).node,
    declarations,
  );
  const configs = [
    object,
    ...(projects?.type === 'ArrayExpression' ? projects.elements : []),
  ];

  return configs
    .map((candidate) =>
      unwrapExpression(
        readStaticProperty(candidate, 'testEnvironment', declarations).node,
      ),
    )
    .filter(
      (node) =>
        node?.type === 'StringLiteral' && legacyEnvironments.has(node.value),
    );
}

/** Report the old environment and offer a literal-only source edit. */
export function auditJestEnvironment({ projectDir, sourceRoots }) {
  const canFix = createAuditFixTargetChecker({ projectDir, sourceRoots });

  return JEST_CONFIG_PATHS.flatMap((relativePath) => {
    const filePath = resolve(projectDir, relativePath);
    const source = cachedReadFile(filePath);
    if (!source) return [];

    const { configs, declarations } = readConfigs(source, relativePath);
    const nodes = new Set(
      configs.flatMap((config) => environmentsIn(config, declarations)),
    );
    if (!nodes.size) return [];
    const fixable = canFix(filePath);

    return [...nodes].map((node) => {
      const { start, end, value } = node;
      const original = source.slice(start, end);
      const quote = original[0];
      return makeFinding({
        id: 'legacy-jest-jsdom-environment',
        filePath,
        line: nodeLine(node),
        message: `The Jest environment "${value}" uses jest-environment-jsdom, which Core 5 no longer installs.`,
        details: [
          `Set testEnvironment to "${coreEnvironment}"${fixable ? ' or run emulsify-audit --fix' : ''}.`,
        ],
        docs,
        ...(fixable && {
          fix: {
            filePath,
            start,
            end,
            original,
            replacement: quote + coreEnvironment + quote,
          },
        }),
      });
    });
  });
}
