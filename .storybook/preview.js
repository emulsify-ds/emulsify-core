/**
 * @file Storybook preview configuration shared by Emulsify projects.
 */

import { getRules } from 'axe-core';
import { defaultDecorateStory, useEffect } from 'storybook/preview-api';
import Twig from 'twig';
import { twigExtensionInstallers } from 'virtual:emulsify-twig-extension-installers';
import {
  mergePreviewAnnotations,
  mergePreviewParameters,
  normalizePreviewAnnotations,
  normalizePreviewOverrideModule,
} from '../src/storybook/preview-parameters.js';
import {
  applyStoryDecorators,
  renderPreviewStory,
} from '../src/storybook/preview-decorator.js';
import { warnUnsupportedStorybookOverrideExtensions } from '../src/storybook/override-diagnostics.js';
import { attachStorybookBehaviors } from '../src/storybook/platform-behaviors.js';
import { setupTwig } from '../src/storybook/twig/setup.js';
import {
  fetchCSSFiles,
  getEmulsifyEnvironment,
  getStorybookPlatformAdapter,
} from './utils.js';

const previewOverrideModules = import.meta.glob(
  [
    // Installed package path: node_modules/@emulsify/core/.storybook -> project root.
    '../../../../config/emulsify-core/storybook/preview.js',
    // Local development path: repo .storybook -> repo root.
    '../config/emulsify-core/storybook/preview.js',
  ],
  { eager: true },
);
const [previewOverrideModule] = Object.values(previewOverrideModules);
if (!previewOverrideModule) {
  warnUnsupportedStorybookOverrideExtensions(
    'preview.js',
    getEmulsifyEnvironment().ignoredStorybookPreviewOverrides,
  );
}
const externalOverrides = normalizePreviewOverrideModule(
  previewOverrideModule,
  {
    warnOnIgnored: true,
  },
);

/**
 * Active platform behavior used by the shared preview decorators.
 *
 * @type {ReturnType<typeof getStorybookPlatformAdapter>}
 */
const platformAdapter = getStorybookPlatformAdapter();

/**
 * Deferred Drupal behavior shim import.
 *
 * The decorator awaits this promise when Drupal behaviors are enabled so that
 * `attachBehaviors()` is available before a story asks for it.
 *
 * @type {Promise<*>}
 */
const platformBehaviorShimReady = platformAdapter.loadDrupalBehaviorShim
  ? import('./_drupal.js')
  : Promise.resolve();

/** @type {Array<Function>} Configured Twig.js extension installers. */
const configuredTwigExtensions = twigExtensionInstallers;

/**
 * Filters accessibility rules by matching tags.
 * @param {string[]} [tags=[]] List of WCAG rule tags to enable.
 * @returns {{id: string, enabled: boolean}[]} Array of rule configurations.
 */
function enableRulesByTag(tags = []) {
  const allRules = getRules();
  return allRules.map((rule) =>
    tags.some((t) => rule.tags.includes(t))
      ? { id: rule.ruleId, enabled: true }
      : { id: rule.ruleId, enabled: false },
  );
}

/**
 * Precomputed Axe accessibility rules enabled by default.
 * @type {{id: string, enabled: boolean}[]}
 */
const AxeRules = enableRulesByTag([
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22aa',
  'best-practice',
]);

/**
 * Storybook React wraps story functions in React elements before decorators run.
 * Preserve that React-safe behavior while giving old stringifying decorators a
 * useful string result for legacy Twig stories.
 *
 * @param {Function} storyFn Storybook story function.
 * @param {Function[]} decorators Storybook decorators.
 * @returns {Function} Decorated story function.
 */
export const applyDecorators = (storyFn, decorators) =>
  applyStoryDecorators(defaultDecorateStory, storyFn, decorators);

/**
 * Attach platform behavior on mount and args updates, and render legacy Twig
 * HTML through Core before the result reaches the project wrappers.
 * @type {import('@storybook/react').Decorator}
 */
const platformDecorator = (Story, context) => {
  const { args } = context;

  useEffect(() => {
    void attachStorybookBehaviors({
      adapter: platformAdapter,
      behaviorShimReady: platformBehaviorShimReady,
    });
  }, [args]);

  return renderPreviewStory(Story, context, {
    platformAdapter,
  });
};

// Storybook wraps earlier decorators in later ones. Put Core inside project
// decorators so React wrappers receive the normalized story result.
export const {
  decorators,
  loaders,
  beforeEach,
  beforeAll,
  globalTypes,
  initialGlobals,
  args,
  argTypes,
  argTypesEnhancers,
  tags,
} = mergePreviewAnnotations(
  { decorators: [platformDecorator] },
  normalizePreviewAnnotations(previewOverrideModule),
);

/**
 * Default Storybook parameters before applying overrides.
 * @type {object}
 */
const defaultParams = {
  actions: { argTypesRegex: '^on[A-Z].*' },
  a11y: {
    config: {
      detailedReport: true,
      detailedReportOptions: { html: true },
      rules: AxeRules,
    },
  },
  layout: 'fullscreen',
};

/**
 * Merged Storybook parameters including external overrides.
 * @type {object}
 */
export const parameters = mergePreviewParameters(
  defaultParams,
  externalOverrides,
);

// Initialize platform-agnostic Twig helpers and eager-load story CSS.
setupTwig(Twig, { extensions: configuredTwigExtensions });
await fetchCSSFiles(parameters);
