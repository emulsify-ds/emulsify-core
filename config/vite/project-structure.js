/**
 * @file Shared component structure and output path resolution.
 *
 * The helpers here keep source-root discovery, Rollup entry keys, copied asset
 * destinations, Twig namespaces, and Storybook roots aligned. Resolved
 * structure objects are memoized by environment object identity for one
 * process.
 */

import {
  basename,
  dirname,
  isAbsolute,
  matchesGlob,
  normalize,
  relative,
  resolve,
  sep,
} from 'path';
import { globSync } from 'glob';
import { safeExists, safeRealPath } from './utils/fs-safe.js';
import { replaceLastSlash, toPosixPath } from './utils/paths.js';
import { DEFAULT_SKIP_DIRS } from './utils/source-directory-skips.js';
import { unique } from '../../src/extensions/shared/lists.js';

export { replaceLastSlash, toPosixPath };

/** @typedef {{name: string, directory: string, storybook?: boolean|string[]}} SourceRoot */

/**
 * Cache resolved structures for environment objects without keeping them alive.
 *
 * @type {WeakMap<object, object>}
 */
let projectStructureCache = new WeakMap();

/** @type {object|null} */
let defaultProjectStructureCache = null;

/** Strip a JS, JSX, or SCSS extension from an output key. */
const stripAssetExtension = (filePath) =>
  filePath.replace(/\.(scss|jsx?)$/i, '');

/** Insert "/css|js" bucket unless SDC=true; strip extension. */
export function injectBucket(rel, bucket, SDC) {
  const withoutExt = stripAssetExtension(rel);
  if (SDC) {
    return bucket === 'css' ? `${withoutExt}__style` : withoutExt;
  }
  return replaceLastSlash(rel, `/${bucket}/`).replace(/\.(scss|jsx?)$/i, '');
}

/**
 * Relativize an absolute path from a base directory using POSIX separators.
 *
 * @param {string} absPath - Absolute file path.
 * @param {string} baseDir - Absolute base directory.
 * @returns {string} POSIX relative path.
 */
export function relativeFrom(absPath, baseDir) {
  return toPosixPath(relative(baseDir, absPath));
}

/**
 * Determine whether a file is inside a source root.
 *
 * @param {string} absPath - Absolute file path.
 * @param {string} rootDir - Absolute root path.
 * @returns {boolean} TRUE when the file is inside the root.
 */
function isInsideRoot(absPath, rootDir) {
  const rel = relative(rootDir, absPath);
  return (
    Boolean(rel) &&
    rel !== '..' &&
    !rel.startsWith(`..${sep}`) &&
    !isAbsolute(rel)
  );
}

/**
 * Determine whether a path is the same as a root or inside it.
 *
 * @param {string} absPath - Absolute file path.
 * @param {string} rootDir - Absolute root path.
 * @returns {boolean} TRUE when the path is inside or equal to the root.
 */
function isSameOrInsideRoot(absPath, rootDir) {
  return !relative(rootDir, absPath) || isInsideRoot(absPath, rootDir);
}

function mirrorOverlapsRoot(projectDir, roots) {
  const destination = resolve(projectDir, 'components');
  const physicalDestination = safeExists(destination)
    ? safeRealPath(destination)
    : resolve(safeRealPath(projectDir), 'components');
  const overlaps = (a, b) =>
    isSameOrInsideRoot(a, b) || isSameOrInsideRoot(b, a);

  return roots.find(
    (root) =>
      overlaps(root, destination) ||
      overlaps(safeRealPath(root), physicalDestination),
  );
}

/** Match the file name convention and root-relative project globs in one place. */
function storybookOnly(root, rel) {
  return (
    root?.storybook === true ||
    /^(sb|cl)-/.test(basename(rel)) ||
    (Array.isArray(root?.storybook) &&
      root.storybook.some((pattern) =>
        matchesGlob(rel, toPosixPath(pattern).replace(/^\.\//, '')),
      ))
  );
}

export function declaredSdcDirectories(roots) {
  const byOutput = new Map();
  for (const root of roots) {
    if (root.storybook === true) continue;
    const metadata = globSync('**/*.component.yml', {
      cwd: root.directory,
      nodir: true,
      dot: true,
      ignore: DEFAULT_SKIP_DIRS.map((name) => `**/${name}/**`),
    });
    for (const file of metadata) {
      // A nested declared root owns its metadata, including any exclusions.
      if (
        findSourceRoot(resolve(root.directory, file), roots) !== root ||
        storybookOnly(root, toPosixPath(file))
      )
        continue;
      const directory = resolve(root.directory, dirname(file));
      const path =
        relativeFrom(directory, root.directory) || basename(directory);
      const output = `components/${path}`;
      const previous = byOutput.get(output);
      if (previous && previous.directory !== directory) {
        throw new Error(
          `Multiple Drupal SDC sources would write ./${output}: ${previous.directory} and ${directory}.`,
        );
      }
      byOutput.set(output, { directory, output });
    }
  }
  return [...byOutput.values()].sort(
    (a, b) => b.directory.length - a.directory.length,
  );
}

// Watch builds replace the directory array when component metadata changes.
const sdcIndexes = new WeakMap();

// Match the case-insensitive comparisons made by path.relative on Windows.
function directoryKey(directory) {
  return sep === '\\' ? directory.toLowerCase() : directory;
}

function sdcIndex(directories) {
  const cached = sdcIndexes.get(directories);
  if (cached) return cached;

  const byDirectory = new Map();
  const outputs = new Set();
  for (const record of directories) {
    byDirectory.set(directoryKey(record.directory), record);
    outputs.add(record.output);
  }

  const index = { byDirectory, outputs };
  sdcIndexes.set(directories, index);
  return index;
}

export function sdcComponentOutputPath(filePath, structure) {
  if (!structure.sdcDirectories?.length) return undefined;
  const { byDirectory } = sdcIndex(structure.sdcDirectories);

  // Start with the immediate parent so the innermost component wins.
  let child = resolve(filePath);
  let directory = dirname(child);
  while (directory !== child) {
    const owner = byDirectory.get(directoryKey(directory));
    if (owner) {
      return `${owner.output}/${relativeFrom(filePath, owner.directory)}`;
    }
    child = directory;
    directory = dirname(child);
  }
  return undefined;
}

export function isMirroredComponentPath(fileName, structure) {
  if (
    !structure?.mirrorComponentOutput ||
    !fileName.startsWith('components/')
  ) {
    return false;
  }
  if (!structure.sdcDirectories) return true;
  const { outputs } = sdcIndex(structure.sdcDirectories);

  // Output paths always use forward slashes, including on Windows.
  for (
    let end = fileName.lastIndexOf('/');
    end > 0;
    end = fileName.lastIndexOf('/', end - 1)
  ) {
    if (outputs.has(fileName.slice(0, end))) return true;
  }
  return false;
}

/**
 * Find the most specific source root containing a file.
 *
 * @param {string} absPath - Absolute file path.
 * @param {SourceRoot[]} roots - Source root records.
 * @returns {SourceRoot|null} Matching root record.
 */
export function findSourceRoot(absPath, roots = []) {
  let owner = null;
  for (const root of roots) {
    if (
      (!owner || root.directory.length > owner.directory.length) &&
      isInsideRoot(absPath, root.directory)
    ) {
      owner = root;
    }
  }
  return owner;
}

/**
 * Build fallback component roots for non-variant projects.
 *
 * The recommended `src/components` root wins when present. If a project has a
 * `src/` directory but no `src/components`, root `./components` remains a valid
 * canonical component source for upgrades.
 *
 * @param {{projectDir: string, srcDir: string, srcExists: boolean}} env
 * @returns {SourceRoot[]} Component source roots.
 */
function fallbackComponentRoots({ projectDir, srcDir, srcExists }) {
  const primary =
    basename(srcDir) === 'components' ? srcDir : resolve(srcDir, 'components');
  const rootComponents = resolve(projectDir, 'components');
  const candidates = unique(
    [primary, ...(srcExists ? [rootComponents] : []), rootComponents].filter(
      Boolean,
    ),
  );
  const selected = candidates.find(safeExists) || primary;

  return [{ name: 'components', directory: selected }];
}

/**
 * Build fallback global roots for non-variant projects.
 *
 * @param {{srcDir: string, srcExists: boolean}} env - Project environment.
 * @returns {SourceRoot[]} Global source roots.
 */
function fallbackGlobalRoots({ srcDir, srcExists }) {
  return srcExists ? [{ name: 'global', directory: srcDir }] : [];
}

/**
 * Build Twig namespace roots for explicit structure implementations.
 *
 * @param {SourceRoot[]} structureImplementations
 * @returns {Record<string, string>} Namespace roots.
 */
function implementationNamespaceRoots(structureImplementations) {
  const namespaceRoots = {};

  for (const implementation of structureImplementations) {
    if (!implementation.name || namespaceRoots[implementation.name]) continue;
    namespaceRoots[implementation.name] = implementation.directory;
  }

  if (!namespaceRoots.components && structureImplementations[0]?.directory) {
    namespaceRoots.components = structureImplementations[0].directory;
  }

  return namespaceRoots;
}

/**
 * Build Twig namespace roots for legacy/non-variant projects.
 *
 * @param {{projectDir: string, srcDir: string, srcExists: boolean, componentRootRecords: SourceRoot[]}} env
 * @returns {Record<string, string>} Namespace roots.
 */
function fallbackNamespaceRoots({
  projectDir,
  srcDir,
  srcExists,
  componentRootRecords,
}) {
  const namespaceRoots = {};
  const componentRoot = componentRootRecords[0]?.directory;

  if (componentRoot && safeExists(componentRoot)) {
    namespaceRoots.components = componentRoot;
  }

  const layoutRoot = unique(
    [
      ...(srcExists ? [resolve(srcDir, 'layout')] : []),
      resolve(projectDir, 'src/layout'),
      resolve(projectDir, 'layout'),
    ].filter(Boolean),
  ).find(safeExists);
  const tokensRoot = unique(
    [
      ...(srcExists ? [resolve(srcDir, 'tokens')] : []),
      resolve(projectDir, 'src/tokens'),
      resolve(projectDir, 'tokens'),
    ].filter(Boolean),
  ).find(safeExists);

  if (layoutRoot) {
    namespaceRoots.layout = layoutRoot;
  }
  if (tokensRoot) {
    namespaceRoots.tokens = tokensRoot;
  }

  return namespaceRoots;
}

/**
 * Normalize project-scoped asset roots.
 *
 * @param {string} projectDir - Absolute project root.
 * @param {string[]} assetRoots - Raw asset root paths.
 * @returns {string[]} Safe absolute asset root paths.
 */
function normalizeAssetRoots(projectDir, assetRoots = []) {
  if (!Array.isArray(assetRoots)) return [];

  const projectRoot = resolve(projectDir);

  return unique(
    assetRoots
      .map((root) =>
        typeof root === 'string' && root.trim()
          ? normalize(resolve(projectRoot, root))
          : '',
      )
      .filter(
        (root) =>
          root &&
          (root === projectRoot || root.startsWith(`${projectRoot}${sep}`)),
      ),
  );
}

/**
 * Resolve the serializable project structure model.
 *
 * @param {{
 *   projectDir?: string,
 *   srcDir?: string,
 *   srcExists?: boolean,
 *   SDC?: boolean,
 *   structureImplementations?: SourceRoot[],
 *   assetRoots?: string[],
 *   ignoredAssetRoots?: string[],
 *   assetRebase?: boolean,
 *   selfContainedOutput?: boolean,
 *   platformAdapter?: object
 * }} [env] - Normalized project environment.
 * @returns {object} Project structure model.
 */
export function resolveProjectStructure(env) {
  const cacheableEnv = env && typeof env === 'object' ? env : null;
  if (cacheableEnv?.projectStructure) {
    return cacheableEnv.projectStructure;
  }
  if (cacheableEnv && projectStructureCache.has(cacheableEnv)) {
    return projectStructureCache.get(cacheableEnv);
  }
  if (!cacheableEnv && defaultProjectStructureCache) {
    return defaultProjectStructureCache;
  }

  const defaultProjectDir = process.cwd();
  const defaultSrcDir = resolve(defaultProjectDir, 'src');
  const resolvedEnv = cacheableEnv || {};
  const {
    projectDir = defaultProjectDir,
    srcDir = defaultSrcDir,
    srcExists = safeExists(defaultSrcDir),
    SDC = false,
    assetRoots: rawAssetRoots = [],
    ignoredAssetRoots = [],
    assetRebase = true,
    selfContainedOutput = true,
    platformAdapter = {},
  } = resolvedEnv;
  const structureImplementations =
    Array.isArray(resolvedEnv.structureImplementations) &&
    resolvedEnv.structureImplementations.length
      ? resolvedEnv.structureImplementations
      : Array.isArray(resolvedEnv.structureRoots) &&
          resolvedEnv.structureOverrides
        ? resolvedEnv.structureRoots.map((directory, index) => ({
            name: index === 0 ? 'components' : `structure-${index + 1}`,
            directory,
          }))
        : [];
  const structureOverrides = structureImplementations.length > 0;
  const componentRootRecords = structureOverrides
    ? structureImplementations
    : fallbackComponentRoots({ projectDir, srcDir, srcExists });
  const globalRootRecords = structureOverrides
    ? []
    : fallbackGlobalRoots({ srcDir, srcExists });
  const namespaceRoots = structureOverrides
    ? implementationNamespaceRoots(structureImplementations)
    : fallbackNamespaceRoots({
        projectDir,
        srcDir,
        srcExists,
        componentRootRecords,
      });
  const componentRoots = componentRootRecords.map((root) => root.directory);
  const globalRoots = globalRootRecords.map((root) => root.directory);
  const assetRoots = normalizeAssetRoots(projectDir, rawAssetRoots);
  const namespaceRootValues = Object.values(namespaceRoots);
  const sourceRoots = unique(
    [...componentRoots, ...globalRoots].filter(Boolean),
  );
  const sourceRootRecords = [...componentRootRecords, ...globalRootRecords];
  const componentStoryRoots = srcExists
    ? componentRoots.filter((root) => !isSameOrInsideRoot(root, srcDir))
    : componentRoots;
  const storyRoots = structureOverrides
    ? componentRoots
    : unique(
        [...(srcExists ? [srcDir] : []), ...componentStoryRoots].filter(
          Boolean,
        ),
      );
  const twigRoots = unique(
    [
      ...componentRoots,
      ...namespaceRootValues,
      ...(structureOverrides ? [] : [srcDir]),
    ].filter(Boolean),
  );
  const wantsMirror = Boolean(
    platformAdapter?.build?.mirrorDistComponentsToRoot &&
    (SDC || (srcExists && !structureOverrides)),
  );
  const overlappingComponentRoot = wantsMirror
    ? mirrorOverlapsRoot(projectDir, [...sourceRoots, ...assetRoots])
    : undefined;
  const mirrorComponentOutput = wantsMirror && !overlappingComponentRoot;

  const structure = {
    projectDir,
    structureOverrides,
    componentRootRecords,
    globalRootRecords,
    componentRoots,
    globalRoots,
    assetRoots,
    assetRebase: assetRebase !== false,
    selfContainedOutput: selfContainedOutput !== false,
    sourceRoots,
    ignoredAssetRoots: unique(ignoredAssetRoots),
    sourceRootRecords,
    storyRoots,
    twigRoots,
    namespaceRoots,
    output: {
      components: 'components',
      global: platformAdapter?.build?.globalOutputDirectory,
      js: 'js',
      css: 'css',
      storybook: 'storybook',
    },
    outputStrategy: platformAdapter?.outputStrategy || 'dist',
    outputMode: platformAdapter?.outputStrategy || 'dist',
    mirrorComponentOutput,
    overlappingComponentRoot,
    sdcDirectories:
      mirrorComponentOutput && structureOverrides
        ? declaredSdcDirectories(componentRootRecords)
        : undefined,
    SDC: Boolean(SDC),
  };

  if (cacheableEnv) {
    projectStructureCache.set(cacheableEnv, structure);
  } else {
    defaultProjectStructureCache = structure;
  }

  return structure;
}

/**
 * Clear the process-local project structure memoization cache.
 *
 * @returns {void}
 */
export function resetProjectStructureCache() {
  projectStructureCache = new WeakMap();
  defaultProjectStructureCache = null;
}

/**
 * A fallback global root indexes all of src/ at once. Its relative path
 * already starts with the discovered directory name.
 */
function sourceLocation(filePath, structure) {
  const root = findSourceRoot(filePath, structure.sourceRootRecords);
  if (!root) return null;
  const rel = relativeFrom(filePath, root.directory);
  const global = structure.globalRootRecords.includes(root);
  if (global && /^(components|util)(\/|$)/.test(rel)) return null;
  const storybook = storybookOnly(root, rel);
  const prefix = structure.output.global;
  let path = global ? rel : `${root.name}/${rel}`;
  if (global && !storybook && prefix && !rel.startsWith(`${prefix}/`)) {
    path = `${prefix}/${rel}`;
  }
  return { root, rel, global, path, storybook };
}

/** Generated sprites must respect the same exclusions as individual copies. */
export function isStorybookSource(filePath, structure) {
  const root = findSourceRoot(filePath, structure.sourceRootRecords);
  return storybookOnly(
    root,
    root ? relativeFrom(filePath, root.directory) : filePath,
  );
}

/** Resolve Vite-imported files and direct copies against the same roots. */
export function sourceAssetOutputPath(filePath, structure) {
  const source = sourceLocation(filePath, structure);
  if (!source) return null;
  if (source.storybook) return `${structure.output.storybook}/${source.path}`;
  return sdcComponentOutputPath(filePath, structure) || source.path;
}

/**
 * Return the extensionless Vite entry key. CSS needs a separate internal
 * key wherever a script can have the same output stem.
 */
export function compiledAssetOutputPath(filePath, type, structure, ctx) {
  const source = sourceLocation(filePath, structure);
  if (!source) return null;
  const bucket = type === 'css' ? 'css' : 'js';
  if (source.storybook) {
    return injectBucket(
      `${structure.output.storybook}/${source.path}`,
      bucket,
      true,
    );
  }

  const sdcOutput = sdcComponentOutputPath(filePath, structure);
  if (sdcOutput) return injectBucket(sdcOutput, bucket, true);
  if (source.global || source.root.name !== 'components') {
    return injectBucket(source.path, bucket, true);
  }
  if (structure.structureOverrides) {
    return `${structure.output[bucket]}/${stripAssetExtension(source.rel)}`;
  }
  return injectBucket(
    source.path,
    bucket,
    ctx.SDC && !structure.overlappingComponentRoot,
  );
}

/** Resolve copied files for declared roots and fallback components. */
export function copiedComponentOutputPath(filePath, structure) {
  const source = sourceLocation(filePath, structure);
  if (!source || source.global || source.storybook) return null;
  return sdcComponentOutputPath(filePath, structure) || source.path;
}

/** Resolve copied files for the fallback source tree outside components. */
export function copiedGlobalOutputPath(filePath, structure) {
  const source = sourceLocation(filePath, structure);
  return source?.global && !source.storybook ? source.path : null;
}
