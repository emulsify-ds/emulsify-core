/**
 * @file Storybook preview parameter override helpers.
 */

import {
  storybookOverrideDirectory,
  warnIgnoredStorybookOverride,
} from './override-diagnostics.js';

/**
 * Determine whether a value is a plain object suitable for recursive merging.
 *
 * @param {*} value - Candidate value.
 * @returns {boolean} TRUE when value is a plain object.
 */
function isPlainObject(value) {
  return (
    Boolean(value) &&
    Object.prototype.toString.call(value) === '[object Object]'
  );
}

const functionAnnotations = [
  'decorators',
  'loaders',
  'beforeEach',
  'beforeAll',
  'argTypesEnhancers',
];
const objectAnnotations = ['globalTypes', 'initialGlobals', 'args', 'argTypes'];
export const previewAnnotationNames = Object.freeze([
  ...functionAnnotations,
  ...objectAnnotations,
  'tags',
]);

/**
 * Normalize the value of a known Storybook annotation.
 * @param {string} name - Supported annotation name.
 * @param {*} value - Imported annotation value.
 * @returns {*} Normalized value, or undefined when absent or malformed.
 */
function normalizeAnnotation(name, value) {
  if (functionAnnotations.includes(name)) {
    if (typeof value === 'function') return [value];
    return Array.isArray(value) &&
      value.every((entry) => typeof entry === 'function')
      ? value
      : undefined;
  }
  if (name === 'tags') {
    return Array.isArray(value) &&
      value.every((entry) => typeof entry === 'string')
      ? value
      : undefined;
  }
  return isPlainObject(value) ? value : undefined;
}

/**
 * Distinguish a default annotations export from a flat parameters export.
 * @param {*} value - Module's default export.
 * @returns {boolean} True for a parameters wrapper or an annotation-only object.
 */
function isDefaultAnnotations(value) {
  if (!isPlainObject(value)) return false;
  if (isPlainObject(value.parameters)) return true;

  const keys = Object.keys(value);
  // Mixed flat objects remain legacy parameters. A parameters wrapper opts in
  // explicitly when a project needs additional fields on the same object.
  return (
    keys.every(
      (key) =>
        key === 'parameters' ||
        key === 'applyDecorators' ||
        previewAnnotationNames.includes(key),
    ) &&
    keys.some(
      (key) =>
        previewAnnotationNames.includes(key) &&
        normalizeAnnotation(key, value[key]) !== undefined,
    )
  );
}

/**
 * Read supported project annotations without forwarding Storybook's applier.
 * @param {object} [module] - Imported project preview module.
 * @returns {object} Project annotations keyed by their Storybook export names.
 */
export function normalizePreviewAnnotations(module) {
  const defaultExport = module?.default;
  const defaults = isDefaultAnnotations(defaultExport) ? defaultExport : {};
  const annotations = {};

  for (const name of previewAnnotationNames) {
    const value =
      normalizeAnnotation(name, module?.[name]) ??
      normalizeAnnotation(name, defaults[name]);
    if (value !== undefined) annotations[name] = value;
  }

  return annotations;
}

/**
 * Combine normalized Core and project annotations without adding defaults.
 * @param {object} [core={}] - Normalized Core annotations.
 * @param {object} [project={}] - Normalized project annotations.
 * @returns {object} Combined Storybook annotations.
 */
export function mergePreviewAnnotations(core = {}, project = {}) {
  const annotations = {};

  for (const name of functionAnnotations) {
    if (core[name] || project[name]) {
      annotations[name] = [...(core[name] ?? []), ...(project[name] ?? [])];
    }
  }

  for (const name of objectAnnotations) {
    if (core[name] || project[name]) {
      annotations[name] = { ...core[name], ...project[name] };
    }
  }

  if (core.tags || project.tags) {
    annotations.tags = [
      ...new Set([...(core.tags ?? []), ...(project.tags ?? [])]),
    ];
  }

  return annotations;
}

/**
 * Merge Storybook preview parameters while preserving nested defaults.
 *
 * Arrays and non-object values are intentionally replaced by overrides. Plain
 * objects merge recursively so partial `a11y.config` overrides keep defaults
 * such as the enabled rule list unless a project explicitly replaces them.
 *
 * @param {object} [defaults={}] - Default Storybook parameters.
 * @param {object} [overrides={}] - Project override parameters.
 * @returns {object} Merged parameters.
 */
export function mergePreviewParameters(defaults = {}, overrides = {}) {
  const merged = { ...defaults };

  for (const [key, value] of Object.entries(overrides || {})) {
    if (value === undefined) continue;

    // Storybook parameter keys are intentionally dynamic.
    const current = merged[key];
    const nextValue =
      isPlainObject(current) && isPlainObject(value)
        ? mergePreviewParameters(current, value)
        : value;

    // Storybook parameter keys are intentionally dynamic.
    merged[key] = nextValue;
  }

  return merged;
}

/**
 * Extract parameter overrides from a Vite-imported project preview module.
 *
 * Supports both direct parameter objects:
 *   export default { layout: 'centered' }
 *
 * And Storybook-shaped modules:
 *   export const parameters = { layout: 'centered' }
 *   export default { parameters: { layout: 'centered' } }
 *
 * @param {object} [module] - Imported preview override module.
 * @param {{warnOnIgnored?: boolean}} [options] - Emit a warning for an ignored module.
 * @returns {object} Preview parameter overrides.
 */
export function normalizePreviewOverrideModule(
  module,
  { warnOnIgnored = false } = {},
) {
  const defaultExport = module?.default;

  if (isPlainObject(module?.parameters)) {
    return module.parameters;
  }
  if (isPlainObject(defaultExport?.parameters)) {
    return defaultExport.parameters;
  }
  if (isPlainObject(defaultExport)) {
    return isDefaultAnnotations(defaultExport) ? {} : defaultExport;
  }
  // Keep direct mixed objects on the legacy plain-parameters path.
  if (
    isDefaultAnnotations(module) ||
    (!isPlainObject(module) &&
      Object.keys(normalizePreviewAnnotations(module)).length)
  ) {
    return {};
  }
  if (warnOnIgnored && module) {
    const exports = Object.keys(module);
    const hint = exports.includes('overrideParams')
      ? ' Rename `overrideParams` to `parameters`.'
      : '';
    warnIgnoredStorybookOverride(
      `Ignored Storybook preview override in ${storybookOverrideDirectory}/preview.js. Found exports: ${exports.join(', ') || '(none)'}. Supported shapes are named parameters, default.parameters, a plain default parameter object, or preview annotations.${hint}`,
    );
  }
  if (isPlainObject(module)) {
    return module;
  }

  return {};
}
