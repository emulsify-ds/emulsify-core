/**
 * @file Drupal component mirror plugin.
 *
 * Mirrors built `dist/components/**` files back to project-root `components/**`
 * for Drupal SDC projects that author canonical components under `src/`.
 */

import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'fs';
import { basename, dirname, join, relative, resolve } from 'path';

import {
  declaredSdcDirectories,
  isStorybookSource,
  sdcComponentOutputPath,
} from '../../project-structure.js';
import { safeExists, safeReadJson } from '../../utils/fs-safe.js';
import { resolvePackageVersion } from '../../utils/package-version.js';
import { toPosixPath } from '../../utils/paths.js';
import {
  isGeneratedSourceMap,
  rebaseSourceMapForMove,
} from '../../utils/source-maps.js';
import { bytesAlreadyOnDisk, filesHaveSameBytes } from './output-freshness.js';
import {
  pruneSdcCopies,
  SDC_STATE_FILE,
  syncSdcCopies,
} from './sdc-copy-state.js';
import { walkFiles } from './source-file-index.js';
import { isStorybookOutput } from './storybook-output.js';

const MIRROR_STATE_FILE = '.emulsify-mirror-state.json';

/**
 * Remove empty parent directories from a start directory up to, but not including,
 * a stopping boundary directory.
 *
 * @param {string} startDir - Directory to prune from.
 * @param {string} stopAtDir - Boundary directory.
 */
const pruneEmptyDirsUpTo = (startDir, stopAtDir) => {
  const stopAbs = resolve(stopAtDir);
  let cursor = resolve(startDir);

  const isEmpty = (dir) => {
    try {
      return readdirSync(dir).length === 0;
    } catch {
      return false;
    }
  };

  while (cursor.startsWith(stopAbs)) {
    if (!isEmpty(cursor)) break;

    try {
      rmdirSync(cursor);
    } catch {
      // Stop at the first directory that cannot be removed.
      break;
    }

    const parent = dirname(cursor);
    if (parent === cursor || parent === stopAbs) break;
    cursor = parent;
  }
};

/**
 * Determine whether a filesystem path is a symbolic link.
 *
 * @param {string} filePath - File path to inspect.
 * @returns {boolean} TRUE when the path exists and is a symlink.
 */
const isSymlink = (filePath) => {
  try {
    return lstatSync(filePath).isSymbolicLink();
  } catch {
    return false;
  }
};

/**
 * Remove a source file, ignoring races where it was already removed.
 *
 * @param {string} sourceFile - Source file path.
 */
const removeSourceFile = (sourceFile) => {
  try {
    unlinkSync(sourceFile);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
};

/**
 * Create a temporary path beside the final destination so rename is atomic.
 *
 * @param {string} destinationFile - Destination file path.
 * @returns {string} Adjacent temporary path.
 */
const createTempDestination = (destinationFile) =>
  join(
    dirname(destinationFile),
    `.${basename(destinationFile)}.${process.pid}.${Date.now()}.${Math.random()
      .toString(36)
      .slice(2)}.tmp`,
  );

/**
 * Copy across filesystems or symlink boundaries, then rename into place.
 *
 * @param {string} sourceFile - Source file path.
 * @param {string} destinationFile - Destination file path.
 */
const copyFileIntoPlace = (sourceFile, destinationFile) => {
  const tempDestination = createTempDestination(destinationFile);

  try {
    copyFileSync(sourceFile, tempDestination);
    renameSync(tempDestination, destinationFile);
    removeSourceFile(sourceFile);
  } catch (error) {
    try {
      unlinkSync(tempDestination);
    } catch {
      /* noop */
    }
    throw error;
  }
};

/**
 * Move a mirrored file into place without exposing copy-then-unlink state.
 *
 * @param {string} sourceFile - Built file under dist.
 * @param {string} destinationFile - Mirrored project-root destination.
 */
const moveFileIntoPlace = (sourceFile, destinationFile) => {
  mkdirSync(dirname(destinationFile), { recursive: true });

  if (filesHaveSameBytes(sourceFile, destinationFile)) {
    removeSourceFile(sourceFile);
    return;
  }

  if (isSymlink(sourceFile) || isSymlink(destinationFile)) {
    copyFileIntoPlace(sourceFile, destinationFile);
    return;
  }

  try {
    renameSync(sourceFile, destinationFile);
  } catch (error) {
    if (error?.code !== 'EXDEV') throw error;
    copyFileIntoPlace(sourceFile, destinationFile);
  }
};

/**
 * Write transformed output bytes atomically, then remove the transient source.
 *
 * Source maps need their relative paths changed before mirroring, so they
 * cannot use the rename-only path above. The destination comparison still
 * preserves stable mtimes when the rebased bytes match the previous cycle.
 *
 * @param {string} sourceFile - Built file under dist.
 * @param {string} destinationFile - Mirrored project-root destination.
 * @param {string} contents - Final destination contents.
 */
const writeContentsIntoPlace = (sourceFile, destinationFile, contents) => {
  mkdirSync(dirname(destinationFile), { recursive: true });

  if (bytesAlreadyOnDisk(destinationFile, contents)) {
    removeSourceFile(sourceFile);
    return;
  }

  const tempDestination = createTempDestination(destinationFile);
  try {
    writeFileSync(tempDestination, contents);
    renameSync(tempDestination, destinationFile);
    removeSourceFile(sourceFile);
  } catch (error) {
    try {
      unlinkSync(tempDestination);
    } catch {
      /* noop */
    }
    throw error;
  }
};

function publish({ source, contents }, destination) {
  if (contents === undefined) moveFileIntoPlace(source, destination);
  else writeContentsIntoPlace(source, destination, contents);
}

/**
 * Safely read the previous mirror state marker.
 *
 * @param {string} markerFile - Marker file path.
 * @returns {object|undefined} Parsed marker state.
 */
const readMirrorState = (markerFile) => {
  const result = safeReadJson(markerFile);
  return result.data;
};

/**
 * Write a mirror state marker.
 *
 * @param {string} markerFile - Marker file path.
 * @param {{ startedAt: string, completedAt: string|null, version: string }} state - Marker state.
 */
const writeMirrorState = (markerFile, state) => {
  mkdirSync(dirname(markerFile), { recursive: true });
  writeFileSync(markerFile, `${JSON.stringify(state, null, 2)}\n`);
};

/**
 * Warn if the previous mirror pass did not complete.
 *
 * @param {string} markerFile - Marker file path.
 */
const warnOnInterruptedMirror = (markerFile) => {
  const previousState = readMirrorState(markerFile);
  if (previousState?.completedAt !== null) return;

  console.warn(
    `Previous Emulsify component mirror build was interrupted before completion; stale mirrored files may exist. Marker: ${markerFile}`,
  );
};

/**
 * Mirror built component files to the project root `./components/` directory.
 *
 * @param {{
 *   enabled: boolean,
 *   projectDir: string,
 *   isMirrored?: (fileName: string) => boolean,
 *   structure?: object,
 *   unchangedOutputs?: Set<string>,
 *   overlappingSourceRoot?: string,
 *   developmentBuild?: boolean,
 *   diagnostics?: object
 * }} opts - Plugin options.
 * @returns {import('vite').PluginOption} Drupal mirror plugin.
 */
export function mirrorComponentsToRoot({
  enabled,
  projectDir,
  isMirrored = () => enabled,
  structure,
  unchangedOutputs = new Set(),
  overlappingSourceRoot,
  developmentBuild = false,
  diagnostics,
}) {
  let outDir = 'dist';
  let watching = Boolean(developmentBuild);
  let ownsOutput = true;
  const rootComponents = join(projectDir, 'components');

  // A link to dist/components makes the staged file its own destination.
  function checkMirrorRoot() {
    const stat = lstatSync(rootComponents, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) {
      throw new Error(
        'Drupal SDC output needs a real ./components directory. Replace the ./components symlink before building.',
      );
    }
    if (stat && !stat.isDirectory()) {
      throw new Error(
        'Drupal SDC output needs ./components to be a directory.',
      );
    }
  }

  return {
    name: 'emulsify-mirror-components-to-root',
    apply: 'build',
    enforce: 'post',
    configResolved(cfg) {
      outDir = cfg.build?.outDir || 'dist';
      watching = Boolean(developmentBuild || cfg.build?.watch);
      ownsOutput = !isStorybookOutput(cfg);
    },
    buildStart() {
      if (!ownsOutput) return;
      if (enabled) checkMirrorRoot();
      if (!overlappingSourceRoot) return;
      const root = toPosixPath(relative(projectDir, overlappingSourceRoot));
      this.warn(
        `Source root "./${root}" overlaps ./components. Keeping split output. Complete Drupal SDC directories need component sources outside ./components, for example in src/components.`,
      );
    },
    watchChange(id, { event } = {}) {
      if (
        !enabled ||
        !ownsOutput ||
        !watching ||
        !structure?.sdcDirectories ||
        (event !== 'delete' && event !== 'create')
      )
        return;
      // The same relative path under another root may have split output.
      // Only the original component owner can authorize removing its file.
      if (isStorybookSource(id, structure)) return;
      const oldPath = sdcComponentOutputPath(id, structure);
      const marker = id.endsWith('.component.yml');
      if (marker) {
        structure.sdcDirectories = declaredSdcDirectories(
          structure.componentRootRecords,
        );
      }
      if (event !== 'delete' || !oldPath) return;
      // Rollup may fail to rebuild a deleted entry. Prune its owned output
      // immediately, retaining any nested components with their own metadata.
      checkMirrorRoot();
      const file = oldPath.replace(/\.scss$/, '.css').replace(/\.jsx$/, '.js');
      pruneSdcCopies(
        rootComponents,
        (path) =>
          path === file ||
          path === file + '.map' ||
          (marker && !isMirrored(path)),
      );
    },
    writeBundle() {
      if (!enabled || !ownsOutput) return;
      // The destination can change while Vite builds, especially in watch mode.
      checkMirrorRoot();
      const markerFile = join(outDir, MIRROR_STATE_FILE);
      warnOnInterruptedMirror(markerFile);

      const startedAt = new Date().toISOString();
      const mirrorState = {
        startedAt,
        completedAt: null,
        version: resolvePackageVersion(projectDir),
      };
      writeMirrorState(markerFile, mirrorState);

      // Vite has written files by writeBundle, while closeBundle can overlap
      // with the next watch cycle observing a partially mirrored dist tree.
      const distComponents = join(outDir, 'components');
      // Once the project has an ownership record, syncSdcCopies handles
      // stale maps too. A second sweep would delete locally edited maps.
      const cleanLegacyMaps =
        !watching &&
        (!structure?.sdcDirectories ||
          !safeExists(join(rootComponents, SDC_STATE_FILE)));
      const staged = new Map();
      let owned;
      if (safeExists(distComponents) || structure?.sdcDirectories) {
        const remaining = [];
        for (const srcFile of walkFiles(distComponents)) {
          const relFromOutDir = toPosixPath(relative(outDir, srcFile));
          if (!isMirrored(relFromOutDir)) {
            remaining.push(toPosixPath(relative(distComponents, srcFile)));
            continue;
          }
          const destFile = join(projectDir, relFromOutDir);

          try {
            const file = { source: srcFile };
            if (isGeneratedSourceMap(srcFile)) {
              file.contents = rebaseSourceMapForMove(
                readFileSync(srcFile, 'utf8'),
                srcFile,
                destFile,
              );
            }
            if (structure?.sdcDirectories) {
              staged.set(toPosixPath(relative(distComponents, srcFile)), file);
              continue;
            }
            publish(file, destFile);
            pruneEmptyDirsUpTo(dirname(srcFile), distComponents);
          } catch (e) {
            if (structure?.sdcDirectories) unchangedOutputs.add(relFromOutDir);
            const message = `Mirror copy failed for ${relFromOutDir}: ${e?.message || e}`;
            diagnostics?.recordError?.({
              message,
              file: destFile,
              outputState: 'incomplete',
            });
            // One-shot builds do not render the watch-cycle failure summary,
            // so preserve their immediate warning through Rollup's logger.
            if (typeof this.warn === 'function') this.warn(message);
            else console.warn(message);
          }
        }

        if (structure?.sdcDirectories) {
          owned = syncSdcCopies(rootComponents, staged, {
            unchangedOutputs,
            publish,
            warn: (message) => this.warn(message),
          });
          // Identical or protected files did not need a move. Discard their
          // staging copies only after the mirror completed successfully.
          for (const { source } of staged.values()) {
            removeSourceFile(source);
            pruneEmptyDirsUpTo(dirname(source), distComponents);
          }
        }

        if (remaining.length) {
          const staging = toPosixPath(
            relative(projectDir, resolve(projectDir, distComponents)),
          );
          const message = `Files outside Drupal SDC directories remain in ${staging}/: ${remaining.sort().join(', ')}. Mark Storybook-only files with the "storybook" key on their structure root.`;
          if (typeof this.warn === 'function') this.warn(message);
          else console.warn(message);
        } else {
          pruneEmptyDirsUpTo(distComponents, outDir);
        }
      }

      // Watch builds intentionally publish source maps for browser debugging.
      // A later production build cleans dist/ but not the mirrored root, so
      // remove maps left under components/ by an earlier watch session.
      if (cleanLegacyMaps) {
        for (const sourceMap of walkFiles(rootComponents)) {
          if (
            !isGeneratedSourceMap(sourceMap) ||
            !isMirrored(toPosixPath(relative(projectDir, sourceMap))) ||
            (owned &&
              !owned.has(
                toPosixPath(relative(rootComponents, sourceMap)).slice(
                  0,
                  -'.map'.length,
                ),
              ))
          ) {
            continue;
          }
          try {
            unlinkSync(sourceMap);
            const parentDir = dirname(sourceMap);
            if (resolve(parentDir) !== resolve(rootComponents)) {
              pruneEmptyDirsUpTo(parentDir, rootComponents);
            }
          } catch (e) {
            const relativeSourceMap = sourceMap.slice(
              join(projectDir, '').length,
            );
            const message = `Production source-map cleanup failed for ${relativeSourceMap}: ${e?.message || e}`;
            diagnostics?.recordError?.({
              message,
              file: sourceMap,
              outputState: 'incomplete',
            });
            if (typeof this.warn === 'function') this.warn(message);
            else console.warn(message);
          }
        }
      }

      writeMirrorState(markerFile, {
        ...mirrorState,
        completedAt: new Date().toISOString(),
      });
    },
  };
}
