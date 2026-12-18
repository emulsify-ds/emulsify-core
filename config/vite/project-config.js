/**
 * @file Normalized project configuration for Emulsify Vite and Storybook.
 *
 * This module is the single Node-side reader for `project.emulsify.json`.
 * Validation is intentionally permissive so existing projects can upgrade
 * without reshaping older config files. Resolved config objects are memoized
 * per project directory and relevant environment signature for one process.
 */

import { normalize, posix, resolve, sep, win32 } from 'path';
import { getPlatformAdapter, normalizePlatformName } from './platforms.js';
import { resolveProjectStructure } from './project-structure.js';
import { safeExists, safeReadJson } from './utils/fs-safe.js';
import { unique } from '../../src/extensions/shared/lists.js';

/**
 * Cache normalized project config by project root and relevant env signature.
 *
 * @type {Map<string, Map<string, object>>}
 */
const projectConfigCache = new Map();

/**
 * Ensure an absolute path stays inside the project directory.
 *
 * @param {string} projectDir - Absolute project root.
 * @param {string} candidate - Path to validate (absolute or relative).
 * @returns {string|null} A safe absolute path, or null if outside projectDir.
 */
export function coerceToProjectPath(projectDir, candidate) {
  if (typeof candidate !== 'string' || !candidate.trim()) return null;

  const absProject = resolve(projectDir);
  const absCandidate = resolve(projectDir, candidate);
  const inProject =
    absCandidate.startsWith(absProject + sep) || absCandidate === absProject;
  return inProject ? absCandidate : null;
}

/**
 * Normalize config strings to lowercase identifiers.
 *
 * @param {*} value - Candidate value.
 * @returns {string} Normalized string.
 */
function normalizeIdentifier(value) {
  return (value || '').toString().toLowerCase().trim();
}

/** Match Unicode characters in the General_Category=Control class. */
const CONTROL_CHARACTER_RE = /\p{Cc}/u;

/**
 * Normalize a structure implementation name without allowing path semantics.
 *
 * Names become output-directory segments and Twig namespace keys. Rejecting
 * path-like values is safer than stripping them: two distinct configured
 * names must never silently collapse onto the same output directory.
 *
 * @param {*} value - Candidate implementation name.
 * @param {number} index - Implementation index for fallback and diagnostics.
 * @returns {string} Safe normalized name.
 * @throws {Error} When an explicit name is not a control-free path segment.
 */
function normalizeStructureImplementationName(value, index) {
  if (typeof value !== 'string') {
    return `structure-${index + 1}`;
  }

  if (CONTROL_CHARACTER_RE.test(value)) {
    throw new Error(
      `Invalid variant.structureImplementations[${index}].name ${JSON.stringify(value)}: expected a single path segment without control characters.`,
    );
  }

  if (!value.trim()) {
    return `structure-${index + 1}`;
  }

  const name = normalizeIdentifier(value);
  if (
    name === '.' ||
    name === '..' ||
    posix.basename(name) !== name ||
    win32.basename(name) !== name
  ) {
    throw new Error(
      `Invalid variant.structureImplementations[${index}].name ${JSON.stringify(value)}: expected a single path segment.`,
    );
  }

  return name;
}

/**
 * Build the environment signature for config values that affect resolution.
 *
 * @param {NodeJS.ProcessEnv|Record<string,string>} env - Environment values.
 * @returns {string} Stable cache-key segment.
 */
function projectConfigEnvSignature(env = {}) {
  const platformOverride = normalizeIdentifier(env.EMULSIFY_PLATFORM);

  return JSON.stringify({
    EMULSIFY_PLATFORM: platformOverride
      ? normalizePlatformName(platformOverride)
      : '',
    EMULSIFY_ASSET_REBASE: normalizeIdentifier(env.EMULSIFY_ASSET_REBASE),
    EMULSIFY_SELF_CONTAINED_OUTPUT: normalizeIdentifier(
      env.EMULSIFY_SELF_CONTAINED_OUTPUT,
    ),
  });
}

/**
 * Resolve whether the build may repair unresolvable CSS asset URLs.
 *
 * On by default: the URLs it repairs are already broken in every output shape
 * except mirrored Drupal SDC, so an opt-in would leave the defect in place for
 * anyone who does not read a changelog. The env override is the bisect tool —
 * a consumer can turn the repair off for one build without editing config.
 *
 * @param {object} rawConfig - Parsed project.emulsify.json contents.
 * @param {NodeJS.ProcessEnv|Record<string,string>} env - Environment values.
 * @returns {boolean} TRUE when the rebase is enabled.
 */
function resolveAssetRebase(rawConfig = {}, env = {}) {
  const override = normalizeIdentifier(env.EMULSIFY_ASSET_REBASE);
  if (override) return !['0', 'false', 'off', 'no'].includes(override);

  return rawConfig?.assets?.rebase !== false;
}

/**
 * Resolve whether project assets remain inside the build output.
 *
 * Self-contained output preserves the existing deployment contract by default.
 * Projects that deploy the complete theme directory may opt into leaner output
 * through project config or a one-build environment override.
 *
 * @param {object} rawConfig - Parsed project.emulsify.json contents.
 * @param {NodeJS.ProcessEnv|Record<string,string>} env - Environment values.
 * @returns {boolean} TRUE when project assets remain in the output directory.
 */
function resolveSelfContainedOutput(rawConfig = {}, env = {}) {
  const override = normalizeIdentifier(env.EMULSIFY_SELF_CONTAINED_OUTPUT);
  if (override) return !['0', 'false', 'off', 'no'].includes(override);

  return rawConfig?.assets?.selfContainedOutput !== false;
}

/**
 * Normalize variant structure implementation declarations.
 *
 * @param {string} projectDir - Absolute project root.
 * @param {Array} implementations - Raw implementation entries.
 * @returns {{name: string, directory: string, storybook?: boolean|string[]}[]} Safe implementation entries.
 * @throws {Error} When valid entries normalize to the same name.
 */
function normalizeStructureImplementations(projectDir, implementations = []) {
  if (!Array.isArray(implementations)) return [];

  const normalized = [];
  const nameIndexes = new Map();

  for (const [index, item] of implementations.entries()) {
    const name = normalizeStructureImplementationName(item?.name, index);
    const rawDirectory =
      typeof item?.directory === 'string' ? item.directory : null;
    const directory = rawDirectory
      ? coerceToProjectPath(projectDir, rawDirectory)
      : null;
    if (!directory) continue;

    const previousIndex = nameIndexes.get(name);
    if (previousIndex !== undefined) {
      throw new Error(
        `Invalid variant.structureImplementations[${index}].name ${JSON.stringify(item?.name)}: normalized name ${JSON.stringify(name)} duplicates variant.structureImplementations[${previousIndex}].name.`,
      );
    }

    const { storybook } = item;
    if (
      storybook !== undefined &&
      typeof storybook !== 'boolean' &&
      !(
        Array.isArray(storybook) &&
        storybook.every((glob) => typeof glob === 'string')
      )
    ) {
      throw new Error(
        `Invalid variant.structureImplementations[${index}].storybook for root "${name}": expected a boolean or an array of glob strings.`,
      );
    }

    nameIndexes.set(name, index);
    normalized.push({
      name,
      directory: normalize(directory),
      ...(storybook !== undefined && { storybook }),
    });
  }

  return normalized;
}

/**
 * Read public asset root configuration from supported project config paths.
 *
 * `assets.roots` is the documented public path.
 * `projectStructure.assetRoots` and `project.assetRoots` remain supported for
 * compatibility with earlier follow-up work and local project experiments.
 *
 * @param {object} rawConfig - Parsed project.emulsify.json contents.
 * @returns {Array} Raw configured asset roots.
 */
function rawAssetRoots(rawConfig = {}) {
  return [
    ...(Array.isArray(rawConfig?.assets?.roots) ? rawConfig.assets.roots : []),
    ...(Array.isArray(rawConfig?.projectStructure?.assetRoots)
      ? rawConfig.projectStructure.assetRoots
      : []),
    ...(Array.isArray(rawConfig?.project?.assetRoots)
      ? rawConfig.project.assetRoots
      : []),
  ];
}

/**
 * Normalize public asset root declarations.
 *
 * Paths must resolve inside the project root. Invalid entries are retained as
 * diagnostics so the audit command can report them without making Storybook or
 * Vite builds fail for existing projects.
 *
 * @param {string} projectDir - Absolute project root.
 * @param {Array} roots - Raw configured asset root entries.
 * @returns {{roots: string[], ignored: string[]}} Normalized asset root state.
 */
function normalizeAssetRoots(projectDir, roots = []) {
  if (!Array.isArray(roots)) return { roots: [], ignored: [] };

  const normalizedRoots = [];
  const ignored = [];

  for (const item of roots) {
    if (typeof item !== 'string' || !item.trim()) {
      continue;
    }

    const directory = coerceToProjectPath(projectDir, item);
    if (!directory) {
      ignored.push(item);
      continue;
    }

    normalizedRoots.push(normalize(directory));
  }

  return {
    roots: unique(normalizedRoots),
    ignored: unique(ignored),
  };
}

/**
 * Keep only the file and native diagnostic for tooling and browser consumers.
 * @param {string} path - Absolute project config path.
 * @param {Error} error - Filesystem or JSON parse failure.
 * @returns {{path: string, message: string, line?: number, column?: number}} Project config diagnostic.
 */
function projectConfigDiagnostic(path, error) {
  const { message } = error;
  const location = /\(line (\d+) column (\d+)\)$/.exec(message);
  const diagnostic = { path, message };
  if (location) {
    diagnostic.line = Number(location[1]);
    diagnostic.column = Number(location[2]);
  }
  return diagnostic;
}

/**
 * Normalize project config for current tooling consumers.
 *
 * @param {string} [projectDir=process.cwd()] - Absolute project root.
 * @param {NodeJS.ProcessEnv|Record<string,string>} [env=process.env] - Environment values.
 * @returns {object} Normalized Emulsify environment/config model.
 */
export function resolveProjectConfig(
  projectDir = process.cwd(),
  env = process.env,
) {
  const root = resolve(projectDir);
  const envSignature = projectConfigEnvSignature(env);
  const cachedByEnv = projectConfigCache.get(root);
  if (cachedByEnv?.has(envSignature)) {
    return cachedByEnv.get(envSignature);
  }

  const configPath = coerceToProjectPath(root, 'project.emulsify.json');
  const rawConfigResult = configPath ? safeReadJson(configPath) : {};
  const rawConfig =
    rawConfigResult?.data && typeof rawConfigResult.data === 'object'
      ? rawConfigResult.data
      : {};

  const srcCandidate = resolve(root, 'src');
  const srcExists = safeExists(srcCandidate);
  const srcDir = srcExists ? srcCandidate : resolve(root, 'components');

  const resolvedPlatform =
    normalizeIdentifier(env.EMULSIFY_PLATFORM) ||
    normalizeIdentifier(rawConfig?.project?.platform) ||
    normalizeIdentifier(rawConfig?.variant?.platform) ||
    'none';
  const platform = normalizePlatformName(resolvedPlatform);
  const platformAdapter = getPlatformAdapter(platform);

  const singleDirectoryComponents = Boolean(
    rawConfig?.project?.singleDirectoryComponents,
  );
  const rawStructureImplementations =
    rawConfig?.variant?.structureImplementations;
  const structureImplementations = normalizeStructureImplementations(
    root,
    rawStructureImplementations,
  );
  const assetRoots = normalizeAssetRoots(root, rawAssetRoots(rawConfig));
  const assetRebase = resolveAssetRebase(rawConfig, env);
  const selfContainedOutput = resolveSelfContainedOutput(rawConfig, env);
  const structureRoots = structureImplementations.map(
    (implementation) => implementation.directory,
  );
  const projectStructure = resolveProjectStructure({
    projectDir: root,
    srcDir,
    srcExists,
    SDC: singleDirectoryComponents,
    structureImplementations,
    assetRoots: assetRoots.roots,
    ignoredAssetRoots: assetRoots.ignored,
    assetRebase,
    selfContainedOutput,
    platformAdapter,
  });

  const config = {
    projectDir: root,
    platform,
    machineName:
      typeof rawConfig?.project?.machineName === 'string'
        ? rawConfig.project.machineName
        : undefined,
    srcExists,
    srcDir,
    singleDirectoryComponents,
    SDC: singleDirectoryComponents,
    structureOverrides: projectStructure.structureOverrides,
    structureImplementations,
    structureRoots,
    assetRoots: projectStructure.assetRoots,
    ignoredAssetRoots: projectStructure.ignoredAssetRoots,
    assetRebase: projectStructure.assetRebase,
    selfContainedOutput: projectStructure.selfContainedOutput,
    componentRoots: projectStructure.componentRoots,
    globalRoots: projectStructure.globalRoots,
    namespaceRoots: projectStructure.namespaceRoots,
    outputStrategy: platformAdapter.outputStrategy,
    outputMode: platformAdapter.outputStrategy,
    projectStructure,
    platformAdapter,
    adapter: platformAdapter,
    projectConfig: rawConfig,
  };
  if (rawConfigResult.error) {
    config.projectConfigError = projectConfigDiagnostic(
      configPath,
      rawConfigResult.error,
    );
  }

  const rootCache = cachedByEnv || new Map();
  rootCache.set(envSignature, config);
  projectConfigCache.set(root, rootCache);

  return config;
}

/**
 * Clear the process-local project config memoization cache.
 *
 * Tests call this to avoid cross-test pollution when they mutate fixture
 * projects in the same Node process.
 *
 * @returns {void}
 */
export function resetProjectConfigCache() {
  projectConfigCache.clear();
}
