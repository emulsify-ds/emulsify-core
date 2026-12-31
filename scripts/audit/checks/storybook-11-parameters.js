/**
 * @file Audit Storybook annotations and offer conservative source edits.
 */

import {
  collectModuleDeclarations,
  identifierName,
  moduleBody,
  parseStoryModule,
  resolveModuleValue,
  staticPropertyName,
  unwrapExpression,
  visitAst,
} from '../lib/story-ast.js';

const annotations = new Set(['parameters', 'argTypes', 'globalTypes']);
const removedFeatures = new Set([
  'argTypeTargetsV7',
  'disallowImplicitActionsInRenderV8',
  'legacyDecoratorFileOrder',
  'changeDetection',
]);

function exportedValues(ast) {
  return moduleBody(ast).flatMap((statement) => {
    if (statement.type === 'ExportDefaultDeclaration') {
      return [{ name: 'default', value: statement.declaration }];
    }
    if (
      statement.type !== 'ExportNamedDeclaration' ||
      statement.source ||
      statement.exportKind === 'type'
    ) {
      return [];
    }

    const { declaration, specifiers } = statement;
    if (declaration?.type === 'VariableDeclaration') {
      return declaration.declarations
        .filter(({ id }) => id.type === 'Identifier')
        .map(({ id, init }) => ({ name: id.name, value: init, local: id }));
    }
    if (declaration?.type === 'FunctionDeclaration') {
      return [{ name: declaration.id.name, value: declaration }];
    }
    return specifiers
      .filter(({ type }) => type === 'ExportSpecifier')
      .map(({ exported, local }) => ({
        name: identifierName(exported),
        value: local,
      }));
  });
}

function isEditableObject(object) {
  const names = new Set();
  return object.properties.every((property) => {
    const name = staticPropertyName(property);
    if (
      !name ||
      property.type !== 'ObjectProperty' ||
      property.computed ||
      names.has(name)
    ) {
      return false;
    }
    names.add(name);
    return true;
  });
}

function readObject(node, context, editable = true) {
  const input = unwrapExpression(node);
  const object = resolveModuleValue(input, context.declarations);
  if (object?.type !== 'ObjectExpression') return [];

  // A module-local alias used only here can be edited at its declaration.
  // A shared source object may also be used outside these annotations.
  const onlyReference =
    input.type === 'Identifier' &&
    context.identifiers.get(input.name) === 2 &&
    unwrapExpression(context.declarations.get(input.name)?.value) === object;
  const safe =
    editable && (input === object || onlyReference) && isEditableObject(object);
  return object.properties.flatMap((property) => {
    const name = staticPropertyName(property);
    return name
      ? [{ name, value: property.value, property, object, editable: safe }]
      : [];
  });
}

function isLiteralValue(expression) {
  const value = unwrapExpression(expression);
  switch (value?.type) {
    case 'StringLiteral':
    case 'NumericLiteral':
    case 'BooleanLiteral':
    case 'NullLiteral':
    case 'BigIntLiteral':
      return true;
    case 'TemplateLiteral':
      return value.expressions.length === 0;
    case 'UnaryExpression':
      return (
        ['+', '-'].includes(value.operator) &&
        value.argument.type === 'NumericLiteral'
      );
    case 'ArrayExpression':
      return value.elements.every(isLiteralValue);
    case 'ObjectExpression':
      return (
        isEditableObject(value) &&
        value.properties.every((property) => isLiteralValue(property.value))
      );
    default:
      return false;
  }
}

function removeDefaultValue({ value, property, object }, { ast, source }) {
  if (!isLiteralValue(value) || property.shorthand) return undefined;

  let { start, end } = property;
  const tokens = ast.tokens.filter((token) => token.type.label);
  const next = tokens.find((token) => token.start >= end);
  if (next?.type.label === ',') {
    end = next.end;
  } else if (object.properties.length > 1) {
    const previous = tokens.findLast((token) => token.end <= start);
    if (previous?.type.label !== ',') return undefined;
    start = previous.start;
  }

  if (
    property.leadingComments?.length ||
    property.trailingComments?.length ||
    ast.comments.some((comment) => comment.start >= start && comment.end <= end)
  ) {
    return undefined;
  }

  const lineStart = source.lastIndexOf('\n', start - 1) + 1;
  const lineEnd = source.indexOf('\n', end);
  if (
    lineEnd !== -1 &&
    !source.slice(lineStart, start).trim() &&
    !source.slice(end, lineEnd).trim()
  ) {
    start = lineStart;
    end = lineEnd + 1;
  }
  return { start, end, replacement: '' };
}

function relocateSubtitle({ property, object }, { source }) {
  if (
    property.shorthand ||
    object.properties.some((item) => staticPropertyName(item) === 'docs')
  ) {
    return undefined;
  }

  // Preserve the original colon, trivia, and expression, including parentheses.
  const valueText = source.slice(property.key.end, property.end);
  return {
    start: property.start,
    end: property.end,
    replacement: 'docs: { subtitle' + valueText + ' }',
  };
}

function inspectParameters(fields, context, story, add) {
  for (const field of fields) {
    if (field.name === 'componentSubtitle') {
      add(
        'component-subtitle',
        field.property,
        story
          ? 'Remove parameters.componentSubtitle from the story. Set parameters.docs.subtitle on the meta or in the preview.'
          : 'Move parameters.componentSubtitle to parameters.docs.subtitle.',
        !story && field.editable && relocateSubtitle(field, context),
      );
    }
    if (field.name === 'viewport') {
      for (const { name, property } of readObject(field.value, context)) {
        if (name !== 'defaultViewport') continue;
        add(
          'default-viewport',
          property,
          'Move parameters.viewport.defaultViewport to initialGlobals.viewport.value.',
        );
      }
    }
    if (context.kind === 'preview' && field.name === 'options') {
      for (const { name, property } of readObject(field.value, context)) {
        if (name === 'storySort') {
          add(
            'story-sort',
            property,
            'Move parameters.options.storySort to the storySorts array in the main override for Storybook 11.',
          );
        }
      }
    }
  }
}

function inspectAnnotation(name, node, context, story, editable, add) {
  const fields = readObject(node, context, editable);
  if (name === 'parameters') {
    inspectParameters(fields, context, story, add);
    return;
  }

  for (const field of fields) {
    for (const option of readObject(field.value, context, field.editable)) {
      if (option.name !== 'defaultValue') continue;
      if (name === 'argTypes') {
        add(
          'argtypes-default-value',
          option.property,
          'Remove argTypes.' +
            field.name +
            '.defaultValue. Use args for starting values, or table.defaultValue for Docs table text.',
          option.editable &&
            context.ast.tokens?.length &&
            removeDefaultValue(option, context),
        );
      } else {
        add(
          'globaltypes-default-value',
          option.property,
          'Move globalTypes.' +
            field.name +
            '.defaultValue to initialGlobals.' +
            field.name +
            '.',
        );
      }
    }
  }
}

function inspectExportedObject(fields, context, story, add) {
  for (const field of fields) {
    if (annotations.has(field.name)) {
      inspectAnnotation(
        field.name,
        field.value,
        context,
        story,
        field.editable,
        add,
      );
    }
  }
}

function inspectMain(exports, context, add) {
  for (const { name, value } of exports) {
    if (!['default', 'extendConfig'].includes(name)) continue;
    const resolved = resolveModuleValue(value, context.declarations);
    const functionBody = [
      'ArrowFunctionExpression',
      'FunctionExpression',
      'FunctionDeclaration',
    ].includes(resolved?.type)
      ? resolved.body
      : undefined;
    const results =
      functionBody?.type === 'BlockStatement'
        ? functionBody.body
            .filter((statement) => statement.type === 'ReturnStatement')
            .map((statement) => statement.argument)
        : [functionBody ?? value];

    for (const result of results) {
      for (const field of readObject(result, context)) {
        if (field.name !== 'features') continue;
        for (const flag of readObject(field.value, context)) {
          if (removedFeatures.has(flag.name)) {
            add(
              'feature-flag',
              flag.property,
              'Remove features.' +
                flag.name +
                ' from the main override. Storybook 11 ignores this feature flag.',
            );
          }
        }
      }
    }
  }
}

function inspectStoryAssignments(context, exports, add) {
  const stories = new Set(
    exports
      .filter(({ name }) => name !== 'default')
      .map(
        ({ name, value, local }) =>
          local?.name ?? (identifierName(value) || name),
      ),
  );
  for (const statement of moduleBody(context.ast)) {
    const assignment = statement.expression;
    const target = assignment?.left;
    if (
      assignment?.type !== 'AssignmentExpression' ||
      assignment.operator !== '=' ||
      target?.type !== 'MemberExpression' ||
      !stories.has(identifierName(target.object))
    ) {
      continue;
    }

    const name = staticPropertyName(target);
    if (
      name === 'story' &&
      resolveModuleValue(assignment.right, context.declarations)?.type ===
        'ObjectExpression'
    ) {
      add(
        'csf-story-annotation',
        target.property,
        'Move Story.story annotations to a CSF 3 story. Run npx storybook@11 migrate csf-2-to-3 --glob "<story glob>".',
      );
      inspectExportedObject(
        readObject(assignment.right, context),
        context,
        true,
        add,
      );
    } else if (annotations.has(name)) {
      inspectAnnotation(name, assignment.right, context, true, true, add);
    }
  }
}

/**
 * Report obsolete Storybook parameters, annotations and main feature flags.
 *
 * @param {{ast: object, source: string, filePath: string, kind: 'story'|'main'|'preview', canFix?: (filePath: string) => boolean}} options - Parsed module and write eligibility.
 * @returns {object[]} Findings without project-level metadata.
 */
export function auditStorybook11Parameters({
  ast,
  source,
  filePath,
  kind,
  canFix = () => false,
}) {
  const declarations = collectModuleDeclarations(ast);
  const identifiers = new Map();
  visitAst(ast, (node) => {
    if (node.type === 'Identifier') {
      identifiers.set(node.name, (identifiers.get(node.name) || 0) + 1);
    }
  });
  const context = { ast, source, declarations, identifiers, kind };
  const exports = exportedValues(ast);
  const reports = new Map();
  const add = (id, node, message, edit) => {
    const key = id + ':' + node.start;
    if (reports.has(key)) {
      reports.get(key).edit = undefined;
      return;
    }
    reports.set(key, { id: 'storybook-11-' + id, message, node, edit });
  };

  if (kind === 'main') {
    inspectMain(exports, context, add);
  } else {
    for (const { name, value, local } of exports) {
      const editable = !local || identifiers.get(local.name) === 1;
      if (kind === 'preview' && name !== 'default') {
        if (annotations.has(name)) {
          inspectAnnotation(name, value, context, false, editable, add);
        }
        continue;
      }

      const fields = readObject(value, context, editable);
      const parameters = fields.findLast(
        (field) => field.name === 'parameters',
      );
      const wrapped =
        resolveModuleValue(parameters?.value, declarations)?.type ===
        'ObjectExpression';
      if (kind === 'preview' && !wrapped) {
        inspectParameters(fields, context, false, add);
      } else {
        inspectExportedObject(
          fields,
          context,
          kind === 'story' && name !== 'default',
          add,
        );
      }
    }
    if (kind === 'story') inspectStoryAssignments(context, exports, add);
  }

  const counts = new Map();
  for (const { id } of reports.values()) {
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  return [...reports.values()]
    .sort((a, b) => a.node.start - b.node.start)
    .map(({ id, message, node, edit }) => {
      const finding = { id, message, line: node.loc.start.line };
      if (
        edit &&
        counts.get(id) === 1 &&
        !ast.errors.length &&
        canFix(filePath)
      ) {
        const { start, end, replacement } = edit;
        const candidate =
          source.slice(0, start) + replacement + source.slice(end);
        const parsed = parseStoryModule(candidate, filePath);
        if (parsed && !parsed.ast.errors.length) {
          finding.fix = {
            filePath,
            start,
            end,
            original: source.slice(start, end),
            replacement,
          };
        }
      }
      return finding;
    });
}
