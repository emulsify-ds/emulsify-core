/**
 * @file Keep references in additional Drupal SDC files relative to their
 * original targets. The split build output can remain byte-for-byte unchanged.
 */

import { parse } from '@babel/parser';
import { dirname, posix, relative } from 'node:path';

import { replaceStylesheetUrlTokens } from '../../utils/css-urls.js';
import { toPosixPath } from '../../utils/paths.js';
import { splitUrlSuffix } from './asset-url-rebase.js';

const moduleRelative = /^\.\.?\//u;
const absoluteOrDocumentUrl = /^(?:[/?#]|[a-z][a-z0-9+.-]*:)/iu;
const computedCssUrl = /^(?:var|env)\(/iu;
const mapDirective = /^[#@]\s*sourceMappingURL\s*=/u;
const cssMapTrailer = /\/\*[#@]\s*sourceMappingURL=[^*]*\*\/(?=\s*$)/u;

function copyPathPrefix(originalFile, copiedFile) {
  return toPosixPath(relative(dirname(copiedFile), dirname(originalFile)));
}

function rebaseUrl(value, prefix) {
  const { path, suffix } = splitUrlSuffix(value);
  return posix.join(prefix, path) + suffix;
}

/** Keep stylesheet URLs pointing to the files used by the split stylesheet. */
export function rebaseCopiedCss(source, originalFile, copiedFile) {
  const prefix = copyPathPrefix(originalFile, copiedFile);
  return replaceStylesheetUrlTokens(
    source.replace(cssMapTrailer, ''),
    ({ value, quote, match }) => {
      if (
        !prefix ||
        !value ||
        absoluteOrDocumentUrl.test(value) ||
        computedCssUrl.test(value)
      ) {
        return match;
      }
      return 'url(' + quote + rebaseUrl(value, prefix) + quote + ')';
    },
  );
}

function* walkNodes(root) {
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    yield node;

    for (const child of Object.values(node)) {
      if (Array.isArray(child)) {
        for (const entry of child) if (entry?.type) pending.push(entry);
      } else if (child?.type) {
        pending.push(child);
      }
    }
  }
}

function stringValue(node) {
  if (node?.type === 'StringLiteral') return node.value;
  if (node?.type === 'TemplateLiteral' && !node.expressions.length) {
    return node.quasis[0]?.value.cooked;
  }
  return undefined;
}

function isImportMetaMember(node, member) {
  return (
    node?.type === 'MemberExpression' &&
    !node.computed &&
    node.object.type === 'MetaProperty' &&
    node.object.meta.name === 'import' &&
    node.object.property.name === 'meta' &&
    node.property.name === member
  );
}

function isModuleDeclaration(node) {
  return (
    node.type === 'ImportDeclaration' ||
    node.type === 'ExportAllDeclaration' ||
    node.type === 'ExportNamedDeclaration' ||
    node.type === 'ImportExpression'
  );
}

/**
 * Keep imports and Vite-generated relative asset URLs pointing into the split
 * build. Shared JS chunks and preloaded styles are neither copied nor changed.
 */
export function rebaseCopiedJs(
  source,
  originalFile,
  copiedFile,
  { relativeBase = false } = {},
) {
  const prefix = copyPathPrefix(originalFile, copiedFile);
  const { program, comments } = parse(source, {
    sourceType: 'unambiguous',
    createImportExpressions: true,
    attachComment: false,
  });
  const edits = comments
    .filter(({ value }) => mapDirective.test(value))
    .map(({ start, end }) => ({ start, end, text: '' }));

  const rewrite = (node, modulePath = false) => {
    const value = stringValue(node);
    if (
      !prefix ||
      !value ||
      (modulePath
        ? !moduleRelative.test(value)
        : absoluteOrDocumentUrl.test(value))
    ) {
      return;
    }

    const path = rebaseUrl(value, prefix);
    const relocated =
      moduleRelative.test(path) || path.startsWith('/') ? path : './' + path;
    edits.push({
      start: node.start,
      end: node.end,
      text: JSON.stringify(relocated),
    });
  };

  for (const node of walkNodes(program)) {
    if (isModuleDeclaration(node)) {
      rewrite(node.source, true);
    } else if (
      node.type === 'NewExpression' &&
      node.callee.name === 'URL' &&
      isImportMetaMember(node.arguments[1], 'url')
    ) {
      rewrite(node.arguments[0]);
    } else if (
      node.type === 'CallExpression' &&
      isImportMetaMember(node.callee, 'resolve')
    ) {
      rewrite(node.arguments[0], true);
    } else if (
      relativeBase &&
      node.type === 'VariableDeclarator' &&
      node.id.name === '__vite__mapDeps' &&
      node.init?.type === 'ArrowFunctionExpression'
    ) {
      // Vite 8's finalized dynamic-import helper stores relative preload URLs
      // in this table and resolves them against the entry's import.meta.url.
      for (const child of walkNodes(node.init)) {
        if (child.type !== 'ArrayExpression') continue;
        for (const dependency of child.elements) rewrite(dependency);
      }
    }
  }

  let rewritten = '';
  let cursor = 0;
  for (const { start, end, text } of edits.sort((a, b) => a.start - b.start)) {
    rewritten += source.slice(cursor, start) + text;
    cursor = end;
  }
  return rewritten + source.slice(cursor);
}
