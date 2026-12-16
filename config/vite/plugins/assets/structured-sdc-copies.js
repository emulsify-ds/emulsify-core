/**
 * @file Add complete Drupal components without changing the 4.x split build.
 */

import { lstatSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';

import {
  findSourceRoot,
  overlappingSdcSourceRoot,
  relativeFrom,
} from '../../project-structure.js';
import { safeRealPath } from '../../utils/fs-safe.js';
import { rebaseCopiedCss, rebaseCopiedJs } from './sdc-copy-references.js';
import { pruneSdcCopies, syncSdcCopies } from './sdc-copy-state.js';
import {
  isComponentMetadataFile,
  isStaticSourceAsset,
} from './source-file-index.js';
import { isStorybookOutput } from './storybook-output.js';

function componentDirectories(sourceFiles, roots) {
  const components = new Map();
  for (const file of sourceFiles) {
    if (!file.endsWith('.component.yml')) continue;
    const root = findSourceRoot(file, roots);
    if (!root) continue;
    const directory = dirname(file);
    components.set(directory, {
      directory,
      marker: file,
      path: relativeFrom(directory, root.directory) || basename(directory),
    });
  }
  return components;
}

function componentFor(file, components) {
  let directory = dirname(file);
  while (directory !== dirname(directory)) {
    const component = components.get(directory);
    if (component) return component;
    directory = dirname(directory);
  }
  return undefined;
}

/** Only consider files that the original static copiers would publish. */
function isComponentSourceCopy(file) {
  return (
    file.endsWith('.twig') ||
    isComponentMetadataFile(file) ||
    (isStaticSourceAsset(file) && !/\.(?:md|mdx|markdown)$/i.test(file))
  );
}

function componentOutputs(sourceFileIndex, roots, compiled) {
  const sourceFiles = new Set(
    sourceFileIndex.componentFiles().map(({ absPath }) => absPath),
  );
  const components = componentDirectories(sourceFiles, roots);
  const outputs = new Map();
  for (const source of sourceFiles) {
    const component = componentFor(source, components);
    if (!component) continue;
    const built = /\.(?:jsx?|scss)$/i.test(source)
      ? compiled.get(safeRealPath(source))
      : undefined;
    if (!built && !isComponentSourceCopy(source)) continue;

    const relative = relativeFrom(source, component.directory);
    const name = `${component.path}/${built ? relative.slice(0, -extname(relative).length) + extname(built) : relative}`;
    if (outputs.has(name)) {
      throw new Error(
        `Multiple component sources would write ./components/${name}: ${outputs.get(name).source} and ${source}.`,
      );
    }
    outputs.set(name, { source, marker: component.marker, built });
  }
  return outputs;
}

/** Publish the extra directory tree after the normal Vite output is finalized. */
export function copyStructuredSdcComponents({
  projectDir,
  structure,
  sourceFileIndex,
}) {
  const destination = resolve(projectDir, 'components');
  let viteRoot = projectDir;
  let outDir = resolve(projectDir, 'dist');
  let relativeBase = false;
  let watching = false;
  let enabled = true;
  let copyThisBuild = false;
  let compiled = new Map();
  let published = new Map();

  function checkDestination() {
    const stats = lstatSync(destination, { throwIfNoEntry: false });
    if (stats?.isSymbolicLink()) {
      throw new Error(
        'Drupal SDC output needs a real ./components directory. Replace the ./components symlink before building.',
      );
    }
    if (stats && !stats.isDirectory()) {
      throw new Error(
        'Drupal SDC output needs ./components to be a directory.',
      );
    }
  }

  return {
    name: 'emulsify-copy-structured-sdc-components',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      enabled = !isStorybookOutput(config);
      viteRoot = config.root || projectDir;
      outDir = resolve(viteRoot, config.build?.outDir || 'dist');
      relativeBase =
        config.base === './' ||
        config.base === '' ||
        Boolean(config.experimental?.renderBuiltUrl);
      watching = Boolean(config.build?.watch);
    },
    buildStart() {
      copyThisBuild = false;
      if (!enabled) return;
      const overlap = overlappingSdcSourceRoot(projectDir, structure);
      if (overlap) {
        this.warn(
          `Source root "./${relativeFrom(overlap, projectDir)}" overlaps ./components. Keeping split output. Complete Drupal SDC directories need component sources outside ./components, for example in src/components.`,
        );
        return;
      }
      checkDestination();
      copyThisBuild = true;
    },
    generateBundle(_options, bundle) {
      if (!copyThisBuild) return;
      compiled = new Map();
      // Observe Vite's names before stable watch output can drop unchanged CSS.
      for (const output of Object.values(bundle)) {
        if (
          output.type === 'chunk' &&
          output.isEntry &&
          /\.jsx?$/.test(output.facadeModuleId ?? '')
        ) {
          compiled.set(safeRealPath(output.facadeModuleId), output.fileName);
        } else if (
          output.type === 'asset' &&
          output.fileName.endsWith('.css')
        ) {
          for (const original of output.originalFileNames ?? []) {
            const name = basename(original);
            if (/^(?:_|cl-|sb-)/.test(name) || !name.endsWith('.scss'))
              continue;
            compiled.set(
              safeRealPath(resolve(viteRoot, original)),
              output.fileName,
            );
          }
        }
      }
    },
    watchChange(id, { event } = {}) {
      if (!enabled || !watching || (event !== 'delete' && event !== 'create'))
        return;
      sourceFileIndex.refresh();
      if (
        event !== 'delete' ||
        !copyThisBuild ||
        overlappingSdcSourceRoot(projectDir, structure)
      )
        return;
      checkDestination();
      const removed = [];
      for (const [name, { source, marker }] of published) {
        if (source === id || marker === id) {
          removed.push(name);
          published.delete(name);
        }
      }
      // The old split build may still hold a deleted JS or Sass entry and
      // abort recompilation. Clean only the known root copies in that case.
      if (removed.length) pruneSdcCopies(destination, removed);
    },
    writeBundle: {
      order: 'post',
      handler(options = {}) {
        if (!copyThisBuild) return;
        checkDestination();
        const output = options.dir ? resolve(viteRoot, options.dir) : outDir;
        const planned = componentOutputs(
          sourceFileIndex,
          structure.componentRootRecords,
          compiled,
        );
        const copies = new Map();
        for (const [name, { source, built }] of planned) {
          if (!built) {
            copies.set(name, readFileSync(source));
            continue;
          }
          const from = resolve(output, built);
          const to = resolve(destination, name);
          const contents = readFileSync(from, 'utf8');
          copies.set(
            name,
            built.endsWith('.css')
              ? rebaseCopiedCss(contents, from, to)
              : rebaseCopiedJs(contents, from, to, { relativeBase }),
          );
        }
        syncSdcCopies(destination, copies, (message) => this.warn(message));
        published = planned;
      },
    },
  };
}
