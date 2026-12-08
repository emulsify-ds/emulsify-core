/**
 * @file Storybook 11 readiness checks for story and preview usage.
 */

import {
  collectModuleDeclarations,
  identifierName,
  moduleBody,
  nodeLine,
  readStaticProperty,
  resolveModuleValue,
  staticPropertyName,
  unwrapExpression,
  visitAst,
} from '../lib/story-ast.js';

const LINKS = '@storybook/addon-links';
const THEMES = '@storybook/addon-themes';
const STORYBOOK_GLOBAL = '@storybook/global';
const legacyLinkProps = new Set(['kind', 'story']);
const contextReplacements = {
  argTypes:
    'Use context.args for story values or your framework’s reflection API for component metadata.',
  kind: 'Use context.title instead.',
  story: 'Use context.name instead.',
};
const visionReplacements = new Map([
  ['protanomaly', 'protanopia'],
  ['deuteranomaly', 'deuteranopia'],
  ['tritanomaly', 'tritanopia'],
]);
const storyCallbackArguments = new Map([
  ['render', 1],
  ['decorators', 1],
  ['play', 0],
  ['loaders', 0],
  ['beforeEach', 0],
  ['afterEach', 0],
]);
const flowNodeTypes = new Set([
  'TypeAnnotation',
  'TypeCastExpression',
  'TypeAlias',
  'OpaqueType',
  'InterfaceDeclaration',
  'TypeParameterDeclaration',
  'TypeParameterInstantiation',
  'EnumDeclaration',
]);

function isMember(node) {
  return ['MemberExpression', 'OptionalMemberExpression'].includes(node?.type);
}

function stringValue(node) {
  if (node?.type === 'StringLiteral') return node.value;
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0].value.cooked;
  }
  return '';
}

function moduleSpecifier(node) {
  switch (node?.type) {
    case 'ImportDeclaration':
    case 'ExportNamedDeclaration':
    case 'ExportAllDeclaration':
    case 'ImportExpression':
      return stringValue(node.source);
    case 'CallExpression':
      if (
        node.callee.type === 'Import' ||
        (node.callee.type === 'Identifier' && node.callee.name === 'require')
      ) {
        return stringValue(node.arguments[0]);
      }
      return '';
    default:
      return '';
  }
}

function linkBindings(ast, declarations) {
  const imports = new Set();
  const components = new Set();
  const functions = new Set();
  const namespaces = new Set();

  for (const statement of moduleBody(ast)) {
    if (
      statement.type !== 'ImportDeclaration' ||
      statement.importKind === 'type'
    ) {
      continue;
    }

    const specifier = moduleSpecifier(statement);
    for (const binding of statement.specifiers) {
      if (binding.importKind === 'type') continue;

      const local = binding.local.name;
      imports.add(local);
      if (specifier !== LINKS && specifier !== LINKS + '/react') continue;

      if (binding.type === 'ImportNamespaceSpecifier') namespaces.add(local);
      else if (
        identifierName(binding.imported) === 'LinkTo' ||
        (binding.type === 'ImportDefaultSpecifier' &&
          specifier === LINKS + '/react')
      ) {
        components.add(local);
      } else if (identifierName(binding.imported) === 'linkTo') {
        functions.add(local);
      }
    }
  }

  // Recognize the standard names in snippets without a binding. An explicit
  // import or local declaration for another component takes precedence.
  if (!imports.has('LinkTo') && !declarations.has('LinkTo')) {
    components.add('LinkTo');
  }
  if (!imports.has('linkTo') && !declarations.has('linkTo')) {
    functions.add('linkTo');
  }

  return { components, functions, namespaces };
}

function namedLink(node, names, namespaces, memberName) {
  if (['Identifier', 'JSXIdentifier'].includes(node?.type)) {
    return names.has(node.name);
  }
  if (!isMember(node) && node?.type !== 'JSXMemberExpression') return false;
  if (!namespaces.has(node.object?.name)) return false;

  const property =
    node.type === 'JSXMemberExpression'
      ? node.property.name
      : staticPropertyName(node);
  return (
    property === memberName ||
    (memberName === 'LinkTo' && property === 'default')
  );
}

function legacyLinkObject(node, declarations) {
  const value = resolveModuleValue(node, declarations);
  return (
    value?.type === 'ObjectExpression' &&
    value.properties.some((property) =>
      legacyLinkProps.has(staticPropertyName(property)),
    )
  );
}

function checkLink(node, bindings, declarations, report) {
  const { components, functions, namespaces } = bindings;
  if (
    node.type === 'JSXOpeningElement' &&
    namedLink(node.name, components, namespaces, 'LinkTo')
  ) {
    const legacy = node.attributes.find(
      (attribute) =>
        legacyLinkProps.has(attribute.name?.name) ||
        (attribute.type === 'JSXSpreadAttribute' &&
          legacyLinkObject(attribute.argument, declarations)),
    );
    if (legacy)
      report(
        'storybook-11-legacy-links',
        'Use title and name instead of the kind and story props on LinkTo.',
        legacy,
      );
  }

  if (!['CallExpression', 'OptionalCallExpression'].includes(node.type)) return;
  const callee = unwrapExpression(node.callee);
  const [first, second] = node.arguments;
  if (
    namedLink(callee, components, namespaces, 'LinkTo') &&
    legacyLinkObject(first, declarations)
  ) {
    report(
      'storybook-11-legacy-links',
      'Use title and name instead of the kind and story props on LinkTo.',
      first,
    );
  } else if (
    (callee?.name === 'createElement' ||
      staticPropertyName(callee) === 'createElement') &&
    namedLink(first, components, namespaces, 'LinkTo') &&
    legacyLinkObject(second, declarations)
  ) {
    report(
      'storybook-11-legacy-links',
      'Use title and name instead of the kind and story props on LinkTo.',
      second,
    );
  } else if (
    namedLink(callee, functions, namespaces, 'linkTo') &&
    legacyLinkObject(first, declarations)
  ) {
    report(
      'storybook-11-legacy-links',
      'Pass the title and name positionally as linkTo(title, name).',
      first,
    );
  }
}

function checkContextPattern(pattern, reportField) {
  if (pattern?.type !== 'ObjectPattern') return;
  for (const property of pattern.properties) {
    reportField(staticPropertyName(property), property);
  }
}

function collectCallbackContext(
  value,
  index,
  declarations,
  members,
  reportField,
  visited,
) {
  const callback = resolveModuleValue(value, declarations);
  if (!callback || visited.has(callback)) return;
  visited.add(callback);

  if (callback.type === 'ArrayExpression') {
    for (const entry of callback.elements) {
      collectCallbackContext(
        entry,
        index,
        declarations,
        members,
        reportField,
        visited,
      );
    }
    return;
  }
  const parameter = callback.params?.[index];
  checkContextPattern(parameter, reportField);
  if (parameter?.type !== 'Identifier' || parameter.name === 'context') return;

  visitAst(callback.body, (node) => {
    if (isMember(node) && node.object?.name === parameter.name)
      members.add(node);
  });
}

function callbackProperty(node) {
  if (node.type === 'ObjectMethod') return [staticPropertyName(node), node];
  if (node.type === 'ObjectProperty')
    return [staticPropertyName(node), node.value];
  if (node.type === 'VariableDeclarator')
    return [identifierName(node.id), node.init];
  if (node.type === 'AssignmentExpression' && isMember(node.left)) {
    return [staticPropertyName(node.left), node.right];
  }
  return [];
}

function isContext(node) {
  const value = unwrapExpression(node);
  return (
    value?.name === 'context' ||
    (value?.type === 'CallExpression' &&
      value.callee?.name === 'useStoryContext')
  );
}

function checkVision(node, declarations, report) {
  let value;
  if (node.type === 'ObjectProperty' && staticPropertyName(node) === 'vision') {
    value = node.value;
  } else if (
    node.type === 'AssignmentExpression' &&
    staticPropertyName(node.left) === 'vision'
  ) {
    value = node.right;
  } else {
    return;
  }

  const reportOption = (option) => {
    const simulation = stringValue(resolveModuleValue(option, declarations));
    const replacement = visionReplacements.get(simulation);
    if (replacement) {
      report(
        'storybook-11-vision-simulation',
        'The ' +
          simulation +
          ' vision simulation was removed. Remove it or choose ' +
          replacement +
          '.',
        option,
      );
    }
  };

  reportOption(value);
  for (const name of ['defaultValue', 'value']) {
    reportOption(readStaticProperty(value, name, declarations).node);
  }
  const toolbar = readStaticProperty(value, 'toolbar', declarations).node;
  const items = resolveModuleValue(
    readStaticProperty(toolbar, 'items', declarations).node,
    declarations,
  );
  if (items?.type === 'ArrayExpression') {
    for (const item of items.elements) {
      reportOption(
        readStaticProperty(item, 'value', declarations).node ?? item,
      );
    }
  }
}

function checkImport(node, packageNames, kind, report) {
  const specifier = moduleSpecifier(node);
  if (packageNames && specifier.startsWith('@testing-library/')) {
    const packageName = specifier.split('/').slice(0, 2).join('/');
    if (!packageNames.has(packageName)) {
      report(
        'storybook-11-testing-library-dependency',
        'Declare ' +
          packageName +
          ' in package.json if the project imports it directly.',
        node,
      );
    }
  }
  if (kind === 'code') return;
  if (
    specifier === STORYBOOK_GLOBAL ||
    specifier.startsWith(STORYBOOK_GLOBAL + '/')
  ) {
    report(
      'storybook-11-global-import',
      '@storybook/global is deprecated. Use globalThis.',
      node,
    );
  }
  const importsTheme =
    specifier === THEMES &&
    node.specifiers?.some(
      (binding) =>
        identifierName(binding.imported ?? binding.local) ===
        'useThemeParameters',
    );
  const requiresTheme =
    node.type === 'VariableDeclarator' &&
    moduleSpecifier(node.init) === THEMES &&
    node.id.type === 'ObjectPattern' &&
    node.id.properties.some(
      (property) => staticPropertyName(property) === 'useThemeParameters',
    );

  if (importsTheme || requiresTheme) {
    report(
      'storybook-11-theme-parameters',
      'useThemeParameters was removed. Read context.parameters.themes in your decorator.',
      node,
    );
  }
}

function flowPragmaLine(ast) {
  for (const comment of ast?.comments ?? []) {
    const offset = comment.value.split('\n').findIndex((line) => {
      let text = line.trimStart();
      while (text.startsWith('*')) text = text.slice(1).trimStart();
      return text.startsWith('@flow') && !text[5]?.trim();
    });
    if (offset >= 0) return nodeLine(comment) + offset;
  }
  return 0;
}

function flowSyntax(node) {
  return (
    flowNodeTypes.has(node.type) ||
    node.type.startsWith('Declare') ||
    ['type', 'typeof'].includes(node.importKind) ||
    node.exportKind === 'type'
  );
}

/**
 * Identify Storybook 11 usage and dependency findings in a parsed module.
 *
 * @param {{ast?: object, flowAst?: object, kind: string, packageNames?: Set<string>}} input - Parsed source and project dependency declarations.
 * @returns {{id: string, message: string, line: number}[]} Readiness findings.
 */
export function auditStorybook11Usage({ ast, flowAst, kind, packageNames }) {
  const program = flowAst || ast;
  const findings = [];
  const report = (id, message, node) =>
    findings.push({ id, message, line: nodeLine(node) });
  const declarations = collectModuleDeclarations(program);
  const bindings = linkBindings(program, declarations);
  const callbacksByIndex = [new WeakSet(), new WeakSet()];
  const members = new WeakSet();
  const writes = new WeakSet();
  const reportField = (field, node) => {
    if (Object.hasOwn(contextReplacements, field)) {
      report(
        'storybook-11-legacy-context',
        'Storybook 11 removes context.' +
          field +
          '. ' +
          contextReplacements[field],
        node,
      );
    }
  };
  let flowLine = kind === 'story' ? flowPragmaLine(program) : 0;

  visitAst(program, (node) => {
    checkImport(node, packageNames, kind, report);
    if (kind === 'main' || kind === 'code') return;

    checkLink(node, bindings, declarations, report);
    checkVision(node, declarations, report);
    if (kind === 'story' && !flowLine && flowAst && flowSyntax(node)) {
      flowLine = nodeLine(node);
    }
    const [name, callback] = callbackProperty(node);
    const index = storyCallbackArguments.get(name);
    if (index !== undefined) {
      collectCallbackContext(
        callback,
        index,
        declarations,
        members,
        reportField,
        callbacksByIndex[index],
      );
    }
    if (
      node.type === 'AssignmentExpression' &&
      isMember(node.left) &&
      node.operator === '='
    ) {
      writes.add(node.left);
    }
    if (
      node.type === 'UnaryExpression' &&
      isMember(node.argument) &&
      node.operator === 'delete'
    ) {
      writes.add(node.argument);
    }
    if (
      isMember(node) &&
      !writes.has(node) &&
      (isContext(node.object) || members.has(node))
    ) {
      reportField(staticPropertyName(node), node);
    }
    if (node.type === 'VariableDeclarator' && isContext(node.init)) {
      checkContextPattern(node.id, reportField);
    }
  });

  if (flowLine) {
    findings.push({
      id: 'storybook-11-flow',
      message:
        'Storybook 11 no longer supports Flow stories. Convert this story to TypeScript or JavaScript.',
      line: flowLine,
    });
  }
  return findings.sort((left, right) => left.line - right.line);
}
