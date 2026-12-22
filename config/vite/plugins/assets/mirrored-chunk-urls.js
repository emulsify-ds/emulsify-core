/**
 * @file Keep JavaScript references valid when Drupal moves component output.
 */

import { posix, relative, resolve } from 'node:path';
import remapping from '@jridgewell/remapping';
import { MagicString } from 'magic-string';

import { safeRealPath } from '../../utils/fs-safe.js';
import { toPosixPath } from '../../utils/paths.js';
import { isStorybookOutput } from './storybook-output.js';

const inlineSourceMap = /\/\/# sourceMappingURL=data:[^\r\n]+(?=\r?\n?$)/;

function relativeModulePath(from, to) {
  const path = posix.relative(posix.dirname(from), to);
  return /^\.\.\//.test(path) ? path : `./${path}`;
}

function* moduleSpecifiers(program) {
  const pending = [program];
  while (pending.length) {
    const node = pending.pop();
    if (node.type === 'ImportExpression') {
      yield node.source;
    } else if (
      node.type === 'ImportDeclaration' ||
      node.type === 'ExportAllDeclaration' ||
      node.type === 'ExportNamedDeclaration'
    ) {
      if (node.source) yield node.source;
    }

    for (const child of Object.values(node)) {
      if (Array.isArray(child)) {
        for (const item of child) if (item?.type) pending.push(item);
      } else if (child?.type) {
        pending.push(child);
      }
    }
  }
}

function updateChunkMap(chunk, bundle, edit) {
  const previous = chunk.map;
  if (!previous) return;

  const changes = edit.generateMap({
    source: chunk.fileName,
    hires: 'boundary',
  });
  const map = remapping([changes, previous], () => null);
  map.file = previous.file || chunk.fileName;
  if (previous.debugId) map.debugId = previous.debugId;

  const text = JSON.stringify(map);
  const url = `data:application/json;charset=utf-8;base64,${Buffer.from(text).toString('base64')}`;
  chunk.map = { ...map, toString: () => text, toUrl: () => url };

  const mapAsset = bundle[chunk.sourcemapFileName || `${chunk.fileName}.map`];
  if (mapAsset?.type === 'asset') {
    mapAsset.source = text;
  } else {
    chunk.code = chunk.code.replace(
      inlineSourceMap,
      `//# sourceMappingURL=${url}`,
    );
  }
}

/**
 * Rewrite internal JS imports and Vite-generated asset URLs using the paths
 * files will occupy after the mirror runs.
 *
 * @param {{ projectDir: string, isMirrored: (fileName: string) => boolean }} opts
 * @returns {import('vite').Plugin}
 */
export function mirroredChunkUrls({ projectDir, isMirrored }) {
  let outDirFromProject = 'dist';
  let enabled = true;

  const finalPath = (fileName) =>
    isMirrored(fileName) ? fileName : posix.join(outDirFromProject, fileName);

  return {
    name: 'emulsify-mirrored-chunk-urls',
    apply: 'build',

    config(config) {
      if (isStorybookOutput(config)) return;
      const configured = config.experimental?.renderBuiltUrl;

      return {
        experimental: {
          renderBuiltUrl(fileName, context) {
            const configuredUrl = configured?.(fileName, context);
            if (configuredUrl || context.hostType !== 'js' || context.ssr) {
              return configuredUrl;
            }

            if (!isMirrored(context.hostId) && !isMirrored(fileName)) return;

            const url = relativeModulePath(
              finalPath(context.hostId),
              finalPath(fileName),
            )
              .split('/')
              .map(encodeURIComponent)
              .join('/');
            return {
              runtime: `new URL(${JSON.stringify(url)}, import.meta.url).href`,
            };
          },
        },
      };
    },

    configResolved(config) {
      enabled = !isStorybookOutput(config);
      const root = config.root || projectDir;
      const outDir = resolve(root, config.build.outDir);
      outDirFromProject = toPosixPath(relative(projectDir, outDir));
      if (outDirFromProject === '..' || outDirFromProject.startsWith('../')) {
        // Vite and a consumer may pass different spellings of the same project
        // root, such as /private/var and /var on macOS.
        outDirFromProject = toPosixPath(
          relative(
            safeRealPath(projectDir),
            resolve(safeRealPath(root), relative(root, outDir)),
          ),
        );
      }
    },

    generateBundle: {
      // Vite still needs the original imports when removing CSS-only facades
      // and resolving preload dependencies. Change specifiers after both.
      order: 'post',
      handler({ format }, bundle) {
        if (!enabled || format !== 'es') return;

        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== 'chunk') continue;

          const rewrites = new Map();
          const from = finalPath(chunk.fileName);
          for (const imported of [...chunk.imports, ...chunk.dynamicImports]) {
            if (!Object.hasOwn(bundle, imported)) continue;
            const before = relativeModulePath(chunk.fileName, imported);
            const after = relativeModulePath(from, finalPath(imported));
            if (before !== after) rewrites.set(before, after);
          }
          if (!rewrites.size) continue;

          const edit = new MagicString(chunk.code);
          for (const specifier of moduleSpecifiers(this.parse(chunk.code))) {
            // Minification can emit a literal dynamic import with backticks.
            let path = specifier.value;
            if (specifier.type === 'TemplateLiteral') {
              if (specifier.expressions.length) continue;
              path = specifier.quasis[0].value.cooked;
            }
            const replacement = rewrites.get(path);
            if (replacement) {
              edit.overwrite(
                specifier.start,
                specifier.end,
                JSON.stringify(replacement),
              );
            }
          }

          if (!edit.hasChanged()) continue;
          chunk.code = edit.toString();
          chunk.immutable = false;
          updateChunkMap(chunk, bundle, edit);
        }
      },
    },
  };
}
