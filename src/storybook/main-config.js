/**
 * @file Helpers for applying project Storybook main configuration overrides.
 */

import {
  storybookOverrideDirectory,
  warnIgnoredStorybookOverride,
} from './override-diagnostics.js';

/**
 * Identify a Storybook addon so project config can override default addon
 * options without duplicating the addon in the final list.
 *
 * @param {string|{name?: string}} addon - Storybook addon entry.
 * @returns {string|null} Stable addon key when available.
 */
function addonKey(addon) {
  if (typeof addon === 'string') return addon;
  if (addon && typeof addon.name === 'string') return addon.name;
  return null;
}

/**
 * Merge Storybook addon lists while preserving default addon order.
 *
 * Project addons are appended by default. When a project provides an addon with
 * the same package name as a default addon, its entry replaces the default so
 * projects can configure default addons without creating duplicates.
 *
 * @param {Array<string|object>} defaults - Emulsify Core default addons.
 * @param {Array<string|object>} overrides - Project-provided addons.
 * @param {{ replace?: boolean }} [options] - Whether overrides replace defaults.
 * @returns {Array<string|object>} Final addon list.
 */
export function mergeStorybookAddons(
  defaults = [],
  overrides = [],
  { replace = false } = {},
) {
  if (replace) return [...overrides];

  const merged = [...defaults];
  const indexesByKey = new Map();

  merged.forEach((addon, index) => {
    const key = addonKey(addon);
    if (key) indexesByKey.set(key, index);
  });

  for (const addon of overrides) {
    const key = addonKey(addon);
    const existingIndex = key ? indexesByKey.get(key) : undefined;
    if (existingIndex !== undefined) {
      merged.splice(existingIndex, 1, addon);
      continue;
    }

    if (key) indexesByKey.set(key, merged.length);
    merged.push(addon);
  }

  return merged;
}

/**
 * Normalize an optional project `config/emulsify-core/storybook/main.js` module.
 *
 * @param {object} [module] - ESM module namespace loaded from the project.
 * @param {{warnOnIgnored?: boolean}} [options] - Emit a warning for ignored exports.
 * @returns {{ config: object|Function, extendConfig?: Function, replaceAddons: boolean }}
 * Normalized override details.
 */
export function normalizeStorybookConfigOverrideModule(
  module,
  { warnOnIgnored = false } = {},
) {
  const config = module?.default || {};
  const extendConfig =
    typeof module?.extendConfig === 'function'
      ? module.extendConfig
      : undefined;
  const replaceAddons = module?.replaceAddons === true;

  if (warnOnIgnored && module && !Object.hasOwn(module, 'default')) {
    const exports = Object.keys(module);
    const hasIgnoredExports = exports.some(
      (name) =>
        !(name === 'extendConfig' && extendConfig) &&
        !(
          name === 'replaceAddons' && typeof module.replaceAddons === 'boolean'
        ),
    );
    if (!exports.length || hasIgnoredExports) {
      const hint = exports.includes('configOverrides')
        ? ' Export `configOverrides` as the default export.'
        : '';
      warnIgnoredStorybookOverride(
        `Ignored Storybook main override exports in ${storybookOverrideDirectory}/main.js. Found exports: ${exports.join(', ') || '(none)'}. Supported shapes are a default export and the named extendConfig and replaceAddons exports.${hint}`,
      );
    }
  }

  return { config, extendConfig, replaceAddons };
}

/**
 * Apply project Storybook main config overrides to Emulsify's default config.
 *
 * Default exports extend Core's Vite and head hooks and append addons.
 * Other fields merge shallowly. Export `replaceAddons = true` or include
 * `replaceAddons: true` in the default config object when full replacement is
 * needed. Named `extendConfig()` runs last for advanced cases.
 *
 * @param {object} baseConfig - Emulsify Core Storybook config.
 * @param {{ config?: object|Function, extendConfig?: Function, replaceAddons?: boolean }} [overrides]
 * Project override details.
 * @param {object} [context] - Context passed to config factories.
 * @param {Function} [includeDocs] - Expand Core story globs when Docs is enabled.
 * @returns {Promise<object>} Final Storybook config.
 */
export async function applyStorybookConfigOverrides(
  baseConfig,
  overrides = {},
  context = {},
  includeDocs,
) {
  const rawConfig =
    typeof overrides.config === 'function'
      ? await overrides.config(context)
      : overrides.config;
  const plainConfig =
    rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const configReplaceAddons = plainConfig.replaceAddons === true;
  delete plainConfig.replaceAddons;
  delete plainConfig.extendConfig;
  const replaceAddons = overrides.replaceAddons || configReplaceAddons === true;

  let merged = {
    ...baseConfig,
    ...plainConfig,
  };

  // Keep the head hooks synchronous and wait for Core's async Vite setup.
  for (const name of ['viteFinal', 'previewHead', 'managerHead']) {
    const coreHook = baseConfig[name];
    const projectHook = plainConfig[name];
    if (typeof coreHook !== 'function' || typeof projectHook !== 'function') {
      continue;
    }
    merged[name] = (value, ...args) => {
      const result = coreHook(value, ...args);
      return typeof result?.then === 'function'
        ? result.then((resolved) => projectHook(resolved, ...args))
        : projectHook(result, ...args);
    };
  }

  if (Array.isArray(plainConfig.addons)) {
    merged = {
      ...merged,
      addons: mergeStorybookAddons(baseConfig.addons, plainConfig.addons, {
        replace: replaceAddons,
      }),
    };
  }

  if (typeof overrides.extendConfig === 'function') {
    const extended = await overrides.extendConfig(merged, context);
    if (extended && typeof extended === 'object') {
      merged = extended;
    }
  }

  // A default export or factory that supplies stories owns that list. Only
  // extendConfig sees (and can reorder or remove) the generated entries.
  if (
    includeDocs &&
    !Object.hasOwn(plainConfig, 'stories') &&
    Array.isArray(merged.stories) &&
    Array.isArray(merged.addons) &&
    merged.addons.some((addon) =>
      /(?:^|[/\\])@storybook[/\\]addon-docs(?:[/\\]|$)/.test(addonKey(addon)),
    )
  ) {
    return { ...merged, stories: await includeDocs(merged.stories) };
  }
  return merged;
}
