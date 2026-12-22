/**
 * @file Locate compiled asset paths without running project code.
 */

import {
  EVENT_ID,
  getScalarValue,
  parseEvents,
  SCALAR_STYLE,
  YAMLException,
} from 'js-yaml';
import { lineNumberAt } from '../../lib/text.js';

const infoSections = new Set([
  'libraries-override',
  'libraries-extend',
  'ckeditor5-stylesheets',
]);

// Library files use asset paths as keys. Values beneath them are the asset's
// options. In a theme override both the original key and its replacement count.
function assetPosition(info, parents, key) {
  if (info) return infoSections.has(parents[0]);
  return (
    key &&
    ((parents[1] === 'js' && parents.length === 2) ||
      (parents[1] === 'css' && parents.length === 3))
  );
}

function drupalReferences(source, info, add) {
  // Parsing events supplies offsets into the original text, even in flow
  // mappings. Never expand aliases or deserialize project-defined tags.
  const events = parseEvents(source, {});
  let index = 0;

  function read(parents, mapping, shared = false) {
    const event = events[index];
    index += 1;
    const unsafe = shared || event.anchorStart >= 0 || event.tagStart >= 0;
    if (event.type === EVENT_ID.SCALAR) {
      const value = getScalarValue(source, event);
      mapping?.keys.push(value);
      if (
        assetPosition(info, parents, Boolean(mapping)) &&
        event.style !== SCALAR_STYLE.LITERAL_BLOCK &&
        event.style !== SCALAR_STYLE.FOLDED_BLOCK &&
        source.slice(event.valueStart, event.valueEnd) === value
      ) {
        add(value, event.valueStart, unsafe, mapping);
      }
      return value;
    }
    if (event.type === EVENT_ID.ALIAS) return;
    // Collect the full key set once, including siblings following a candidate.
    // A replacement that duplicates a key would make the YAML invalid.
    const children =
      event.type === EVENT_ID.MAPPING
        ? { mapping: event.start, keys: [] }
        : undefined;
    while (events[index].type !== EVENT_ID.POP) {
      if (event.type === EVENT_ID.DOCUMENT) read(parents);
      else {
        const name = children ? read(parents, children, unsafe) : null;
        read([...parents, name], undefined, unsafe);
      }
    }
    index += 1;
  }

  while (index < events.length) read([]);
}

// Strings, comments and heredocs can all contain convincing example calls.
// Keep each string as a single token so commas inside it cannot end an argument.
function phpTokens(source) {
  const tokens = [];
  const open = /<\?(?:php\b|=)/gi;
  const pattern =
    /\?>|\/\*[\s\S]*?(?:\*\/|$)|(?:\/\/|#(?!\[))[^\r\n]*?(?=\?>|[\r\n]|$)|<<<|->|::|[\w$\\]+|\S/g;
  if (!open.test(source)) return tokens;
  pattern.lastIndex = open.lastIndex;
  let match;
  while ((match = pattern.exec(source))) {
    const [raw] = match;
    if (raw === '?>') {
      open.lastIndex = pattern.lastIndex;
      if (!open.test(source)) break;
      pattern.lastIndex = open.lastIndex;
    } else if (raw === '<<<') {
      const label = source
        .slice(pattern.lastIndex)
        .match(/^[ \t]*['"]?([a-z_]\w*)['"]?[ \t]*\r?\n/i);
      if (!label) break;
      const closing = new RegExp('^[ \\t]*' + label[1] + '\\b', 'gm');
      closing.lastIndex = pattern.lastIndex + label[0].length;
      if (!closing.test(source)) break;
      pattern.lastIndex = closing.lastIndex;
    } else if (/^['"\x60]$/.test(raw)) {
      const start = pattern.lastIndex;
      let end = start;
      while (end < source.length && source[end] !== raw) {
        end += source[end] === '\\' ? 2 : 1;
      }
      if (end >= source.length) break;
      tokens.push({
        value: raw === '\x60' ? 'expression' : 'literal',
        start,
        text: source.slice(start, end),
      });
      pattern.lastIndex = end + 1;
    } else if (!/^(?:\/[/*]|#)/.test(raw)) {
      tokens.push({ value: raw.toLowerCase().replace(/^\\/, '') });
    }
  }
  return tokens;
}

function secondArgument(tokens, offset) {
  let depth = 0;
  let start;
  for (let i = offset; i < tokens.length; i += 1) {
    const { value } = tokens[i];
    if (!depth && (value === ',' || value === ')')) {
      if (start !== undefined) return tokens.slice(start, i);
      if (value === ')') break;
      start = i + 1;
    } else if ('([{'.includes(value)) depth += 1;
    else if (')]}'.includes(value)) depth -= 1;
    else if (!depth && value === ';') break;
  }
  return [];
}

// Match the entire argument so a dynamic prefix or suffix never qualifies.
const uriForms = new Set([
  'literal',
  'get_theme_file_uri ( literal )',
  'get_theme_file_uri ( ) . literal',
  'get_template_directory_uri ( ) . literal',
  'get_stylesheet_directory_uri ( ) . literal',
]);

function wordpressReferences(source, add) {
  const tokens = phpTokens(source);
  for (const [index, token] of tokens.entries()) {
    if (
      !/^wp_(?:enqueue|register)_(?:style|script)$/.test(token.value) ||
      tokens[index + 1]?.value !== '(' ||
      ['->', '::', 'new', 'function'].includes(tokens[index - 1]?.value)
    )
      continue;
    const argument = secondArgument(tokens, index + 2);
    const shape = argument.map(({ value }) => value).join(' ');
    if (!uriForms.has(shape)) continue;
    const literal = argument.find(({ text }) => text !== undefined);
    if (
      literal &&
      !literal.text.includes('$') &&
      /\.(?:css|[cm]?js)(?:[?#]|$)/i.test(literal.text)
    )
      add(literal.text, literal.start);
  }
}

/**
 * Return exact source ranges for local compiled files. A replacement must
 * preserve the surrounding quotes, path prefix, query string and fragment.
 *
 * @param {string} filePath - Project file under audit.
 * @param {string} source - Original file contents.
 * @returns {{path:string,start:number,end:number,line:number,unsafe?:boolean,mapping?:number,key?:string,keys?:string[]}[]} References in source order.
 */
export function compiledReferences(filePath, source) {
  const results = [];
  function add(value, offset, unsafe = false, mapping) {
    const [raw] = value.split(/[?#]/, 1);
    const path = raw.replace(/^\.?\//, '');
    if (
      !/^(?:dist|components)\/[^\\'"$\r\n{}]+\.[\w-]+$/.test(path) ||
      path.split('/').some((part) => !part || part === '.' || part === '..')
    )
      return;
    const start = offset + raw.length - path.length;
    const reference = {
      start,
      end: start + path.length,
      path,
      line: lineNumberAt(source, start),
    };
    if (unsafe) reference.unsafe = true;
    if (mapping) Object.assign(reference, mapping, { key: value });
    results.push(reference);
  }
  if (/\.php$/i.test(filePath)) wordpressReferences(source, add);
  else if (/\.(?:info|libraries)\.yml$/i.test(filePath)) {
    try {
      drupalReferences(source, /\.info\.yml$/i.test(filePath), add);
    } catch (error) {
      if (error instanceof YAMLException) return [];
      throw error;
    }
  }
  return results;
}
