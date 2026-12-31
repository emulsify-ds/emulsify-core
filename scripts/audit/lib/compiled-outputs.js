/** @file Match historical output names to the files in the current Vite build. */

import { basename } from 'node:path';
import { buildInputs, cssAssetFileName } from '../../../config/vite/entries.js';
import {
  copiedComponentOutputPath,
  copiedGlobalOutputPath,
  injectBucket,
  isMirroredComponentPath,
  isStorybookSource,
  relativeFrom,
} from '../../../config/vite/project-structure.js';
import {
  createSourceFileIndex,
  isComponentMetadataFile,
  isStaticSourceAsset,
} from '../../../config/vite/plugins/assets/source-file-index.js';

function add(index, path, value) {
  if (!index.has(path)) index.set(path, new Set());
  index.get(path).add(value);
}

// Only reconstruct historical names here. Current locations come from Vite.
// 4.x removed punctuation, so different entries can share the same old key.
function legacyEntry(key, type) {
  const old = key.replace(/[^a-zA-Z0-9/_-]/g, '');
  return (
    'dist/' + (type === 'css' ? cssAssetFileName(old + '.css') : old + '.js')
  );
}

function previousNames(file, env, type) {
  const { absPath, root, rootType, relPath } = file;
  const global = rootType === 'global';
  const component = !global && root.name === 'components';
  const named = global ? relPath : root.name + '/' + relPath;
  const oldRoot = global ? 'global/' + relPath : named;
  const mirrored = component && env.projectStructure.mirrorComponentOutput;
  const storybook = isStorybookSource(absPath, env.projectStructure);
  // Early Core 5 builds wrote discovered globals without the adapter prefix.
  const prefixedGlobal = global && env.projectStructure.output.global;
  if (!type) {
    const names = ['dist/' + oldRoot];
    if (mirrored) names.push(named);
    if (prefixedGlobal || (global && storybook)) names.push('dist/' + named);
    return names;
  }

  const relative = relativeFrom(absPath, env.projectDir);
  const names = [];
  // Declared roots used per-type buckets. A Drupal project can retain a
  // split reference even if it has since switched to root discovery.
  if (env.structureOverrides || mirrored) {
    const split = type + '/' + (component ? relPath : relative);
    names.push(legacyEntry(split.replace(/\.(?:scss|jsx?)$/, ''), type));
  }
  if (!env.structureOverrides) {
    names.push(legacyEntry(injectBucket(oldRoot, type, env.SDC), type));
  }
  if (mirrored) names.push(named.replace(/\.(?:scss|jsx?)$/, '.' + type));

  // A newly excluded entry may still be referenced at its application
  // location. Earlier Storybook styles used project- or src-relative keys.
  if (prefixedGlobal || storybook) {
    names.push('dist/' + named.replace(/\.(?:scss|jsx?)$/, '.' + type));
    if (storybook && type === 'css') {
      const srcPath = relativeFrom(absPath, env.srcDir);
      const story = env.structureOverrides
        ? relative
        : srcPath.startsWith('../')
          ? relPath
          : srcPath;
      names.push(
        legacyEntry('storybook/' + story.replace(/\.scss$/, ''), type),
      );
    }
  }
  return names;
}

/** Index the same input keys, copied sources and final mirror paths as a build. */
export function compiledOutputs(env) {
  const structure = env.projectStructure;
  const sourceFileIndex = createSourceFileIndex(structure);
  const entries = new Map(
    Object.entries(buildInputs({ ...env, sourceFileIndex })).map(
      ([key, source]) => [source, key],
    ),
  );
  const current = new Set();
  const previous = new Map();
  const excluded = new Map();
  const byName = new Map();

  for (const file of sourceFileIndex.all()) {
    const { absPath } = file;
    const key = entries.get(absPath);
    let type;
    let output;
    if (key) {
      type = absPath.endsWith('.scss') ? 'css' : 'js';
      output = type === 'css' ? cssAssetFileName(key + '.css') : key + '.js';
    } else if (
      isStaticSourceAsset(absPath) ||
      absPath.endsWith('.twig') ||
      (file.rootType === 'component' && isComponentMetadataFile(absPath))
    ) {
      output =
        copiedComponentOutputPath(absPath, structure) ||
        copiedGlobalOutputPath(absPath, structure);
    } else if (!/\.mdx$/i.test(absPath)) continue;

    const oldNames = previousNames(file, env, type);
    if (!output) {
      for (const old of oldNames)
        add(excluded, old, relativeFrom(absPath, env.projectDir));
      continue;
    }
    const final = isMirroredComponentPath(output, structure)
      ? output
      : 'dist/' + output;
    current.add(final);
    add(byName, basename(final), final);
    for (const old of oldNames) add(previous, old, final);
  }
  return { current, previous, excluded, byName };
}
