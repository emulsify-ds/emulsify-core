/**
 * @file Checks the declaration boundary between structure and skin.
 */

import { dirname, join, posix, sep } from 'node:path';
import selectorParser from 'postcss-selector-parser';
import valueParser from 'postcss-value-parser';
import stylelint from 'stylelint';

import { coreDocsUrl } from '../../src/docs-url.js';
import { findBesideSkinRoot, listSkins } from '../vite/skins.js';
import { safeExists } from '../vite/utils/fs-safe.js';

const ruleName = 'emulsify/structure-skin';
const docs = coreDocsUrl('component-authoring.md#structure-and-skin-partials');
const messages = stylelint.utils.ruleMessages(ruleName, {
  palette: `Use role tokens here because palette tokens belong in the palette. See ${docs}`,
  important: `Reserve !important for configured exceptions so skins can override design values. See ${docs}`,
  design: `Move the design declaration to the skin so brands can change it. See ${docs}`,
  layout: `Move the layout declaration to structure so it works across skins. See ${docs}`,
  remap: `Use other roles or a CSS-wide keyword because skin roles only remap existing values. See ${docs}`,
});

const systemColors = new Set(
  (
    'accentcolor accentcolortext activetext buttonborder buttonface buttontext ' +
    'canvas canvastext field fieldtext graytext highlight highlighttext linktext ' +
    'mark marktext selecteditem selecteditemtext visitedtext'
  ).split(' '),
);
const cssWide = new Set([
  'inherit',
  'initial',
  'unset',
  'revert',
  'revert-layer',
]);
const structureResets = new Set(['inherit', 'initial', 'unset']);
const neutralColor = (value) =>
  value === 'transparent' ||
  value === 'currentcolor' ||
  systemColors.has(value);

const borderShorthands = new Set(
  (
    'outline border border-top border-right border-bottom border-left border-block ' +
    'border-block-start border-block-end border-inline border-inline-start border-inline-end'
  ).split(' '),
);
const borderKeywords = new Set(
  'thin medium thick auto none hidden solid dotted dashed double groove ridge inset outset'.split(
    ' ',
  ),
);
const borderSize = /^(?:0|(?:[0-9]+\.?[0-9]*|\.[0-9]+)[a-z]+)$/u;
const sizeToken = /^(?:--bw-[\w-]+|--focus-style)$/u;
const colorProperty =
  /^(?:color|fill|background(?:-image|-color)?|outline-color|border(?:-[\w-]+)?-color)$/u;
const designProperty =
  /^(?:font-(?:family|size|weight)|line-height|letter-spacing|text-transform|(?:box|text)-shadow|(?:backdrop-)?filter|border(?:-[\w-]+)?-radius|(?:mask|transition|animation)(?:-[\w-]+)?)$/u;
const layoutProperty =
  /^(?:display|position|inset(?:-[\w-]+)?|top|right|bottom|left|z-index|float|order|(?:flex|grid|overflow|contain|container)(?:-[\w-]+)?|(?:align|justify|place)-(?:content|items|self)|(?:content-)?visibility|pointer-events)$/u;

function everySelector(declaration, predicate) {
  let rule = declaration.parent;
  while (rule && rule.type !== 'rule') rule = rule.parent;
  if (!rule) return false;

  try {
    return selectorParser().astSync(rule.selector).nodes.every(predicate);
  } catch {
    // Sass interpolation can leave selectors unresolved at lint time.
    return false;
  }
}

function inForcedColors(declaration) {
  let node = declaration.parent;
  while (node) {
    if (
      node.type === 'atrule' &&
      node.name.toLowerCase() === 'media' &&
      /^\(\s*forced-colors\s*:\s*active\s*\)$/iu.test(node.params)
    ) {
      return true;
    }
    node = node.parent;
  }
  return false;
}

function argumentsOf(nodes) {
  const args = [[]];
  for (const node of nodes) {
    if (node.type === 'div' && node.value === ',') args.push([]);
    else if (node.type !== 'space' && node.type !== 'comment')
      args.at(-1).push(node);
  }
  return args;
}

function validVar(node, matchesName, validFallback) {
  const [name, fallback, ...extra] = argumentsOf(node.nodes);
  return (
    extra.length === 0 &&
    name.length === 1 &&
    name[0].type === 'word' &&
    matchesName(name[0].value) &&
    (!fallback || (fallback.length === 1 && validFallback(fallback[0])))
  );
}

function structureAllows(declaration, property, tokens, matchesColor) {
  if (inForcedColors(declaration)) return true;
  const reset = declaration.value.toLowerCase();
  if (property === 'font') return structureResets.has(reset);
  if (/^text-decoration(?:-|$)/u.test(property)) return reset === 'none';

  const isBorder = borderShorthands.has(property);
  if (!isBorder && !colorProperty.test(property))
    return !designProperty.test(property);

  function validColor(node) {
    const value = node.value.toLowerCase();
    if (node.type === 'word') {
      return (
        value === 'none' || structureResets.has(value) || neutralColor(value)
      );
    }
    return (
      node.type === 'function' &&
      value === 'var' &&
      validVar(node, matchesColor, validColor)
    );
  }

  function validBorder(node) {
    if (validColor(node)) return true;
    const value = node.value.toLowerCase();
    if (node.type === 'word')
      return borderKeywords.has(value) || borderSize.test(value);
    if (node.type !== 'function') return false;
    if (['calc', 'min', 'max', 'clamp'].includes(value)) return true;
    return (
      value === 'var' &&
      validVar(node, (name) => sizeToken.test(name), validBorder)
    );
  }

  return tokens.nodes
    .filter(({ type }) => type !== 'space' && type !== 'comment')
    .every(isBorder ? validBorder : validColor);
}

function validRoleRemap(tokens, matchesRole) {
  const [value, ...extra] = argumentsOf(tokens.nodes);
  if (extra.length || value.length !== 1) return false;
  if (value[0].type === 'word')
    return cssWide.has(value[0].value.toLowerCase());
  return isRoleColor(value[0]);

  function isRoleColor(node) {
    if (node.type !== 'function') return false;
    const name = node.value.toLowerCase();
    if (name === 'var') return validVar(node, matchesRole, isMixColor);
    if (name !== 'color-mix') return false;

    const [method, ...colors] = argumentsOf(node.nodes);
    if (
      !/^in [\w-]+(?: (?:shorter|longer|increasing|decreasing) hue)?$/iu.test(
        method.map(({ value }) => value).join(' '),
      ) ||
      colors.length !== 2
    ) {
      return false;
    }

    let hasRole = false;
    for (const color of colors) {
      // A percentage can precede or follow either color.
      const colorNodes = color.filter(
        (part) =>
          part.type !== 'word' ||
          !/^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)%$/u.test(part.value),
      );
      if (color.length > 2 || colorNodes.length !== 1) return false;
      if (isRoleColor(colorNodes[0])) hasRole = true;
      else if (!isNeutral(colorNodes[0])) return false;
    }
    return hasRole;
  }

  function isNeutral(node) {
    return node.type === 'word' && neutralColor(node.value.toLowerCase());
  }

  function isMixColor(node) {
    return isNeutral(node) || isRoleColor(node);
  }
}

function mentionsPalette(tokens, matchesPalette) {
  let found = false;
  tokens.walk((node) => {
    if (
      node.type === 'function' &&
      node.value.toLowerCase() === 'var' &&
      matchesPalette(node.nodes.find(({ type }) => type === 'word')?.value)
    ) {
      found = true;
    }
  });
  return found;
}

function tokenMatcher(patterns, flags = 'u') {
  const matchers = []
    .concat(patterns)
    .map((pattern) => new RegExp(pattern, flags));
  return (name) =>
    name?.startsWith('--') && matchers.some((matcher) => matcher.test(name));
}

function compileExceptions(exceptions) {
  return [].concat(exceptions).map(({ file, property, selector, value }) => ({
    file,
    property: property.toLowerCase(),
    selector: new RegExp(selector, 'u'),
    value,
  }));
}

function matchesException(declaration, property, exceptions) {
  const file = declaration.source?.input.file?.replaceAll('\\', '/');
  return (
    file &&
    exceptions.some(
      (exception) =>
        exception.property === property &&
        (exception.value === undefined ||
          exception.value === declaration.value) &&
        posix.matchesGlob(file, exception.file) &&
        everySelector(declaration, (selector) =>
          selector.nodes.some((node) =>
            exception.selector.test(node.toString().trim()),
          ),
        ),
    )
  );
}

const stringOption = (value) => typeof value === 'string' && value.length > 0;
const exceptionOption = (value) =>
  value &&
  stringOption(value.file) &&
  stringOption(value.property) &&
  stringOption(value.selector) &&
  (value.value === undefined || typeof value.value === 'string');

function projectDirectoryFor(file) {
  let directory = dirname(file);
  let packageDirectory;
  while (directory !== dirname(directory)) {
    if (safeExists(join(directory, 'project.emulsify.json'))) return directory;
    if (!packageDirectory && safeExists(join(directory, 'package.json'))) {
      packageDirectory = directory;
    }
    directory = dirname(directory);
  }
  return packageDirectory;
}

function isBesideSkinFile(file) {
  if (!file?.split(sep).includes('skins')) return false;
  const projectDirectory = projectDirectoryFor(file);
  if (!projectDirectory) return false;

  const installed = new Set(
    listSkins(projectDirectory).map(({ name }) => name),
  );
  return Boolean(findBesideSkinRoot(file, installed, projectDirectory));
}

function checkBoundary(mode, options = {}) {
  return (root, result) => {
    if (
      !stylelint.utils.validateOptions(
        result,
        ruleName,
        { actual: mode, possible: ['structure', 'skin', 'beside'] },
        {
          actual: options,
          optional: true,
          possible: {
            palettePatterns: stringOption,
            rolePatterns: stringOption,
            structureColorProperties: stringOption,
            importantExceptions: exceptionOption,
          },
        },
      )
    ) {
      return;
    }

    const modeForFile =
      mode !== 'skin' && isBesideSkinFile(root.source?.input.file)
        ? 'skin'
        : mode;
    if (modeForFile === 'beside') return;

    const matchesPalette = tokenMatcher(options.palettePatterns ?? [], 'iu');
    const matchesRole = tokenMatcher(options.rolePatterns ?? []);
    const matchesColor = tokenMatcher(options.structureColorProperties ?? []);
    const exceptions = compileExceptions(options.importantExceptions ?? []);
    const report = (node, message) =>
      stylelint.utils.report({ result, ruleName, node, message });

    root.walkAtRules((rule) => {
      if (
        (rule.name.toLowerCase() === 'property' &&
          matchesPalette(rule.params.trim())) ||
        (rule.params.includes('--') &&
          mentionsPalette(valueParser(rule.params), matchesPalette))
      ) {
        report(rule, messages.palette);
      }
    });

    root.walkDecls((declaration) => {
      const property = declaration.prop
        .toLowerCase()
        .replace(/^-(?:webkit|moz|ms)-/u, '');
      const tokens = valueParser(declaration.value);
      if (
        matchesPalette(declaration.prop) ||
        mentionsPalette(tokens, matchesPalette)
      ) {
        report(declaration, messages.palette);
      }
      if (
        declaration.important &&
        !matchesException(declaration, property, exceptions)
      ) {
        report(declaration, messages.important);
      }
      if (
        modeForFile === 'structure' &&
        !structureAllows(declaration, property, tokens, matchesColor)
      ) {
        report(declaration, messages.design);
      }
      if (modeForFile === 'skin') {
        if (
          layoutProperty.test(property) &&
          !everySelector(
            declaration,
            ({ last }) =>
              last?.type === 'pseudo' &&
              /^::?(?:before|after)$/iu.test(last.value),
          )
        ) {
          report(declaration, messages.layout);
        }
        if (
          matchesRole(declaration.prop) &&
          !validRoleRemap(tokens, matchesRole)
        ) {
          report(declaration, messages.remap);
        }
      }
    });
  };
}

checkBoundary.ruleName = ruleName;
checkBoundary.messages = messages;
checkBoundary.meta = { url: docs };

export default stylelint.createPlugin(ruleName, checkBoundary);
