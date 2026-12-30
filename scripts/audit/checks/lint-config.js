/** @file Migrate static ESLint settings and Stylelint plugin references. */

import { basename, resolve } from 'node:path';
import { parse, parseExpression } from '@babel/parser';
import {
  EVENT_MAPPING,
  EVENT_POP,
  EVENT_SCALAR,
  EVENT_SEQUENCE,
  getScalarValue,
  load,
  parseEvents,
} from 'js-yaml';
import { coreDocsUrl } from '../../../src/docs-url.js';
import { createAuditFixTargetChecker } from '../fix.js';
import { cachedReadFile } from '../lib/files.js';
import { makeFinding } from '../lib/findings.js';
import { LINT_CONFIG_PATHS } from '../lib/lint-config-paths.js';
import {
  collectModuleDeclarations,
  moduleBody,
  nodeLine,
  readStaticProperty,
  resolveModuleValue,
  staticPropertyName,
  unwrapExpression,
  visitAst,
} from '../lib/story-ast.js';

const docs = coreDocsUrl('migration-5x.md#migrate-lint-extensions');
const oldPlugin = 'stylelint-selector-bem-pattern';
const newPlugin = '@emulsify/core/stylelint/selector-bem-pattern';

function exportedConfig(statement) {
  if (statement.type === 'ExportDefaultDeclaration')
    return statement.declaration;
  const expression = statement.expression;
  const target = expression?.left;
  if (
    expression?.type === 'AssignmentExpression' &&
    expression.operator === '=' &&
    target.type === 'MemberExpression' &&
    target.object.name === 'module' &&
    staticPropertyName(target) === 'exports'
  )
    return expression.right;
  return undefined;
}

function readConfig(source, fileName) {
  if (fileName.endsWith('.json')) {
    JSON.parse(source.replace(/^\uFEFF/u, ''));
    const expression = parseExpression(source);
    const declarations = new Map();
    const config =
      fileName === 'package.json'
        ? readStaticProperty(expression, 'stylelint', declarations).node
        : expression;
    return { config, declarations, identifiers: new Map() };
  }

  const ast = parse(source, {
    sourceType: 'unambiguous',
    plugins: /\.[cm]?ts$/u.test(fileName) ? ['typescript'] : [],
  });
  const identifiers = new Map();
  visitAst(ast, (node, parent) => {
    if (
      node.type === 'Identifier' &&
      !(parent?.key === node && !parent.computed)
    ) {
      identifiers.set(node.name, (identifiers.get(node.name) || 0) + 1);
    }
  });
  return {
    config: moduleBody(ast).map(exportedConfig).findLast(Boolean),
    declarations: collectModuleDeclarations(ast),
    identifiers,
  };
}

// A shared object may also supply rule IDs or unrelated options. Only rewrite
// literals and direct, single-use aliases at their declarations.
function resolveConfig(node, context) {
  const input = unwrapExpression(node);
  const value = resolveModuleValue(input, context.declarations);
  const editable =
    input === value ||
    (input?.type === 'Identifier' &&
      context.identifiers.get(input.name) === 2 &&
      unwrapExpression(context.declarations.get(input.name)?.value) === value);
  return { value, editable };
}

function eslintSettings(settings, editable) {
  if (settings?.type !== 'ObjectExpression') return [];
  const keys = settings.properties.map(staticPropertyName);
  const known = !keys.includes('') && new Set(keys).size === keys.length;
  return settings.properties.flatMap((property) => {
    const name = staticPropertyName(property);
    if (!name.startsWith('import/')) return [];
    const replacement = name.replace(/^import\//, 'import-x/');
    return [
      {
        node: property.key,
        replacement,
        editable: editable && known && !keys.includes(replacement),
      },
    ];
  });
}

function stylelintPlugins(plugins, editable) {
  const items =
    plugins?.type === 'ArrayExpression' ? plugins.elements : [plugins];
  return items
    .map(unwrapExpression)
    .filter(
      (node) => node?.type === 'StringLiteral' && node.value === oldPlugin,
    )
    .map((node) => ({ node, replacement: newPlugin, editable }));
}

// Walk exported flat config entries, never arbitrary objects in rules or options.
function candidates(context, eslint) {
  const seen = new Set();
  function inspect(node, editable = true) {
    const resolved = resolveConfig(node, context);
    const config = resolved.value;
    if (!config || seen.has(config)) return [];
    seen.add(config);
    const safe = editable && resolved.editable;
    if (config.type === 'ArrayExpression') {
      return config.elements.flatMap((item) =>
        inspect(item?.type === 'SpreadElement' ? item.argument : item, safe),
      );
    }
    if (
      config.type === 'CallExpression' &&
      config.callee.name === 'defineConfig'
    ) {
      return config.arguments.flatMap((argument) => inspect(argument, safe));
    }
    if (config.type !== 'ObjectExpression') return [];
    const field = (name) =>
      readStaticProperty(config, name, context.declarations).node;
    const { value, editable: literal } = resolveConfig(
      field(eslint ? 'settings' : 'plugins'),
      context,
    );
    const check = eslint ? eslintSettings : stylelintPlugins;
    return [
      ...check(value, safe && literal),
      ...inspect(field(eslint ? 'extends' : 'overrides'), safe),
    ];
  }
  return inspect(context.config);
}

// Match just the top-level YAML plugins sequence. A rule option can use
// exactly the same text, so look up source ranges in the parser's events.
function yamlPlugins(source) {
  const plugins = load(source)?.plugins;
  if (!Array.isArray(plugins) || !plugins.includes(oldPlugin)) return [];
  const events = parseEvents(source);
  const matches = [];
  let depth = 0;
  let inPlugins = false;
  for (const [index, event] of events.entries()) {
    if (event.type === EVENT_MAPPING || event.type === EVENT_SEQUENCE) {
      depth += 1;
      if (depth === 2) {
        const key = events[index - 1];
        inPlugins =
          event.type === EVENT_SEQUENCE &&
          key.type === EVENT_SCALAR &&
          getScalarValue(source, key) === 'plugins';
      }
    } else if (event.type === EVENT_POP) {
      depth -= 1;
    } else if (
      inPlugins &&
      depth === 2 &&
      event.type === EVENT_SCALAR &&
      getScalarValue(source, event) === oldPlugin
    ) {
      matches.push(event);
    }
  }
  return matches.map((event) => {
    const { valueStart: start, valueEnd: end } = event;
    const quoted =
      /^['"]$/.test(source[start - 1]) && source[end] === source[start - 1];
    return {
      node: {
        start: quoted ? start - 1 : start,
        end: quoted ? end + 1 : end,
        value: oldPlugin,
      },
      line: source.slice(0, start).split('\n').length,
      replacement: newPlugin,
      editable: event.anchorStart === -1 && event.tagStart === -1,
    };
  });
}

/** Return an edit for each safe literal, leaving config formatting intact. */
export function auditLintConfig({ projectDir, sourceRoots }) {
  const canFix = createAuditFixTargetChecker({ projectDir, sourceRoots });
  return LINT_CONFIG_PATHS.flatMap((path) => {
    const filePath = resolve(projectDir, path);
    const source = cachedReadFile(filePath);
    if (!source) return [];
    const fileName = basename(path);
    const eslint = fileName.startsWith('eslint.config.');
    let entries;
    try {
      entries =
        fileName === '.stylelintrc' || /\.ya?ml$/u.test(fileName)
          ? yamlPlugins(source)
          : candidates(readConfig(source, fileName), eslint);
    } catch {
      return [];
    }
    if (!entries.length) return [];
    const writable = canFix(filePath);
    const distinct = new Map(entries.map((entry) => [entry.node.start, entry]));
    return [...distinct.values()].map(
      ({ node, line, replacement, editable }) => {
        const { start, end, value } = node;
        const original = source.slice(start, end);
        // Plain YAML scalars cannot start with @.
        const quote = original === value ? '"' : original[0];
        const fixable =
          writable &&
          editable &&
          (original === value || original === quote + value + quote);
        return makeFinding({
          id: eslint
            ? 'legacy-eslint-import-setting'
            : 'legacy-stylelint-bem-plugin',
          filePath,
          line: line || nodeLine(node),
          message: eslint
            ? `Rename the ESLint setting "${value}" to "${replacement}".`
            : `Replace the Stylelint plugin "${value}" with "${replacement}".`,
          details: [
            eslint
              ? 'Keep existing import/* rule names.'
              : 'Keep the plugin/selector-bem-pattern rule and its options.',
            fixable
              ? 'Run emulsify-audit --fix to apply this change.'
              : 'Review this configuration and update it manually.',
          ],
          docs,
          ...(fixable && {
            fix: {
              filePath,
              start,
              end,
              original,
              replacement: quote + replacement + quote,
            },
          }),
        });
      },
    );
  });
}
