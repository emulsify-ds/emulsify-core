/**
 * @file Expand Sass glob imports before Vite hands stylesheets to Sass.
 *
 * Adapted from @mlnop/vite-plugin-sass-glob-import (MIT).
 *
 * MIT License
 *
 * Copyright (c) 2023-present, Malven LLC
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import { existsSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { styleText } from 'node:util';
import { globSync } from 'glob';

import { toPosixPath } from '../utils/paths.js';

// Match a complete rule so an ordinary import, a commented-out
// rule or a nearby declaration is never swallowed by a glob expansion.
const RULE =
  /^([ \t]*)(\/\*.*\*\/[ \t]*)?@(import|use|include\s+meta\.load-css\()\s*["']([^"'\r\n]+)["']\)?;?([ \t]*(?:\/[/*].*)?)$/gm;

function matchingStylesheets(directory, request) {
  const pattern = toPosixPath(request);
  const files = globSync(pattern, {
    cwd: directory,
    absolute: false,
    posix: true,
  });

  // Only the directory before the first wildcard must exist. A filename
  // prefix such as "_button-" in "_button-*.scss" is not a directory.
  const base = pattern.slice(
    0,
    pattern.lastIndexOf('/', pattern.indexOf('*')) + 1,
  );
  if (!files.length && base && !existsSync(resolve(directory, base))) {
    console.warn(
      styleText(
        'yellow',
        `Sass Glob Import: Directories don't exist for the glob pattern "${request}"`,
      ),
    );
  }

  return (
    files
      .filter((file) => /\.s[ac]ss$/i.test(file))
      // glob's nodir still returns symlinks to directories.
      .filter((file) =>
        statSync(resolve(directory, file), { throwIfNoEntry: false })?.isFile(),
      )
      .sort((a, b) => a.localeCompare(b, 'en'))
  );
}

/**
 * @returns {import('vite').Plugin} Sass glob preprocessor.
 */
export function sassGlobImports() {
  return {
    name: 'sass-glob-import',
    enforce: 'pre',
    transform(source, id) {
      const extension = /\.(sass|scss)(?:\?direct)?$/.exec(id);
      if (!extension || !source.includes('*')) {
        return { code: source, map: null };
      }

      const directory = dirname(toPosixPath(id));
      const terminator = extension[1] === 'sass' ? '' : ';';
      const code = source.replace(
        RULE,
        (rule, indent, before, type, request, after) => {
          if (!request.includes('*')) return rule;

          const imports = matchingStylesheets(directory, request).map(
            (file) => {
              const statement = type.startsWith('include')
                ? `@include meta.load-css("${file}")`
                : `@${type} "${file}"`;
              return `${indent}${statement}${terminator}`;
            },
          );

          if (before) imports.unshift(indent + before);
          if (after.trim()) imports.push(after);
          return imports.join('\n');
        },
      );
      return { code, map: null };
    },
  };
}
