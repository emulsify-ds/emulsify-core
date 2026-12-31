/**
 * Central Storybook configuration for Emulsify.
 *
 * This shared config defines the default Storybook behavior for consumers of
 * the package, then lets a project layer local overrides on top at the end.
 * The main custom behavior here is:
 * - injecting manager/preview head markup
 * - adapting the shared Vite config for Storybook
 * - wiring Twig template discovery into the Storybook build
 *
 * @module .storybook/main
 */

import fs from 'fs';
import path, { resolve } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { toPosixPath } from '../config/vite/utils/paths.js';
import { resolveEnvironment } from '../config/vite/environment.js';
import { firstExistingFile } from '../config/vite/utils/fs-safe.js';
import {
  applyStorybookConfigOverrides,
  normalizeStorybookConfigOverrideModule,
} from '../src/storybook/main-config.js';
import {
  storybookOverrideDirectory,
  warnUnsupportedStorybookOverrideExtensions,
} from '../src/storybook/override-diagnostics.js';
import { buildAssetStaticDirs } from './main-static-assets.js';
import { createViteFinal } from './main-vite.js';
import {
  installReadyReporter,
  requestedPortFromArgv,
} from './ready-reporter.js';

/**
 * Minimal subset of the resolved Emulsify environment used by this file.
 *
 * @typedef {object} StorybookEnvironment
 * @property {string} projectDir - Absolute path to the consuming project root.
 * @property {boolean} [structureOverrides] - Whether custom structure roots are enabled.
 * @property {string[]} [structureRoots] - Absolute component root paths when overrides are active.
 * @property {string[]} [componentRoots] - Absolute component roots in resolution order.
 * @property {Record<string, string>} [namespaceRoots] - Twig namespace roots.
 * @property {string} [srcDir] - Absolute path to the project's `src` directory when present.
 */

/**
 * Storybook config type used for editor hints in this plain JS file.
 * @typedef {import('@storybook/react-vite').StorybookConfig} StorybookConfig
 */

/**
 * The full path to the current file (ESM compatible).
 * @type {string}
 */
const _filename = fileURLToPath(import.meta.url);

/**
 * The directory name of the current module file.
 * @type {string}
 */
const _dirname = path.dirname(_filename);

// Keep the font local to Storybook and distinct from any story's own Mona Sans.
const fontUrl = './emulsify-theme/MonaSans-Roman.woff2';
const themeFont = `<style>
  @font-face {
    font-family: "Emulsify Mona Sans";
    font-weight: 200 900;
    font-display: swap;
    src: url("${fontUrl}") format("woff2");
  }
</style>`;

/**
 * Reads an optional HTML fragment relative to this config file.
 *
 * Missing files are treated as empty content so downstream projects can opt in
 * to extra markup without making Storybook fail on startup.
 *
 * @param {string} relativePath - Relative path from this file to the HTML fragment.
 * @returns {string} File contents when the fragment exists, otherwise an empty string.
 */
function readOptionalHtmlFragment(relativePath) {
  const fragmentPath = resolve(_dirname, relativePath);

  if (!fs.existsSync(fragmentPath)) {
    return '';
  }

  return fs.readFileSync(fragmentPath, 'utf8');
}

/**
 * Find sibling script overrides only when the supported .js file is absent.
 * @param {string} overridePath - Path where Storybook expects a .js override.
 * @returns {string[]} Alternative script filenames, in extension order.
 */
function findAlternativeOverrideFiles(overridePath) {
  if (fs.existsSync(overridePath)) return [];

  const stem = overridePath.slice(0, -'.js'.length);
  return ['.cjs', '.mjs', '.ts', '.cts', '.mts', '.jsx', '.tsx']
    .map((extension) => `${stem}${extension}`)
    .filter((candidate) => firstExistingFile([candidate]))
    .map((candidate) => path.basename(candidate));
}

/**
 * Reads optional project-level Storybook overrides.
 *
 * Downstream projects can provide this file, but the shared config also needs
 * to load in package-level smoke tests where that project file is absent.
 *
 * @returns {Promise<{ config: object|Function, extendConfig?: Function, replaceAddons: boolean }>}
 * Consumer overrides.
 */
async function loadConfigOverrides() {
  const overridePath = resolve(
    _dirname,
    '../../../../config/emulsify-core/storybook/main.js',
  );

  if (!fs.existsSync(overridePath)) {
    warnUnsupportedStorybookOverrideExtensions(
      'main.js',
      findAlternativeOverrideFiles(overridePath),
    );
    return normalizeStorybookConfigOverrideModule();
  }

  const configOverrides = await import(pathToFileURL(overridePath).href);
  return normalizeStorybookConfigOverrideModule(configOverrides, {
    warnOnIgnored: true,
  });
}

const storyPattern = '**/*.stories.@(js|jsx|ts|tsx)';
const docsPattern = '**/*.@(mdx|stories.@(js|jsx|ts|tsx))';

/** Keep the original globs separate because extendConfig can mutate stories. */
function buildStoryGlobs(env) {
  const roots =
    env.projectStructure?.storyRoots ??
    (env.structureOverrides && env.structureRoots?.length
      ? env.structureRoots
      : [
          resolve(env.projectDir, 'src'),
          resolve(env.projectDir, 'components'),
        ]);

  return new Map(
    roots
      .filter(Boolean)
      .map((root) => [toPosixPath(resolve(root, storyPattern)), root]),
  );
}

/**
 * A nested project glob can give an untitled page a second sidebar ID.
 * Use Storybook's own matchers so project entries keep their titles and
 * ordering. Only scan a root when a project MDX pattern overlaps it.
 */
function storiesForRoot(entry, root, projectDocs, workingDir) {
  const relativeRoot = './' + toPosixPath(path.relative(workingDir, root));
  const overlaps = projectDocs.filter(
    ({ directory }) =>
      directory === '.' ||
      directory === relativeRoot ||
      directory.startsWith(relativeRoot + '/') ||
      relativeRoot.startsWith(directory + '/'),
  );

  if (overlaps.length) {
    const pages = fs
      .globSync('**/*.mdx', { cwd: root, exclude: ['**/node_modules/**'] })
      .map(toPosixPath);
    const remaining = pages.filter(
      (page) =>
        !overlaps.some(({ importPathMatcher }) =>
          importPathMatcher.test(relativeRoot + '/' + page),
        ),
    );
    if (remaining.length !== pages.length) {
      return [
        entry,
        ...remaining.sort().map((files) => ({ directory: root, files })),
      ];
    }
  }
  return [toPosixPath(resolve(root, docsPattern))];
}

/** Only widen Core entries retained by the final project config. */
async function includeDocs(stories) {
  const workingDir = resolvedStorybookEnv.projectDir;
  const custom = stories.filter((entry) => !generatedStories.has(entry));
  let projectDocs = [];
  if (custom.length && custom.length < stories.length) {
    const { normalizeStories } = await import('storybook/internal/common');
    projectDocs = normalizeStories(custom, {
      configDir: _dirname,
      workingDir,
    }).filter(({ files }) => files.includes('mdx'));
  }
  return stories.flatMap((entry) => {
    const root = generatedStories.get(entry);
    return root
      ? storiesForRoot(entry, root, projectDocs, workingDir)
      : [entry];
  });
}

/**
 * Safely apply any user-provided overrides or fall back to an empty object.
 * @type {object}
 */
const safeConfigOverrides = await loadConfigOverrides();

/**
 * Environment details shared across this Storybook config load.
 * @type {StorybookEnvironment}
 */
const resolvedStorybookEnv = resolveEnvironment();
const generatedStories = buildStoryGlobs(resolvedStorybookEnv);
const ignoredStorybookPreviewOverrides = findAlternativeOverrideFiles(
  resolve(
    resolvedStorybookEnv.projectDir,
    storybookOverrideDirectory,
    'preview.js',
  ),
);

/**
 * Render Storybook's startup announcement in the Emulsify reporter's voice.
 *
 * Installed here because this module is itself a Storybook preset: `loadAllPresets`
 * imports it, so a top-level await runs well before the dev server announces
 * itself. Only the ready box is affected, and only when the internal logger is
 * reachable — see `.storybook/ready-reporter.js` for why this is interception
 * rather than `--quiet`.
 *
 * Restricted to `storybook dev`. A static `storybook build` prints no ready box,
 * and the develop reporter deliberately leaves one-shot builds alone.
 */
if (process.argv.includes('dev')) {
  await installReadyReporter({ requestedPort: requestedPortFromArgv() });
}

/**
 * Primary Storybook configuration object.
 * @type {StorybookConfig}
 */
const baseConfig = {
  /**
   * Discover stories from both supported component roots.
   *
   * This shared config supports projects that keep stories under `src` as well
   * as projects that expose a top-level `components` directory.
   *
   * @type {string[]}
   */
  stories: [...generatedStories.keys()],

  /**
   * Mount shared assets into Storybook's static file server.
   *
   * Anything referenced by URL inside stories should live in one of these
   * directories so it works in both `storybook dev` and static builds.
   *
   * @type {Array<string|{from: string, to: string}>}
   */
  staticDirs: [
    { from: resolve(_dirname, 'brand'), to: '/emulsify-theme' },
    ...buildAssetStaticDirs(resolvedStorybookEnv),
  ],

  /**
   * Enable the default addon set used by Emulsify.
   *
   * `a11y` adds accessibility tooling, `links` supports story-to-story
   * navigation, and `themes` exposes theme switching in the Storybook UI.
   *
   * @type {string[]}
   */
  addons: [
    '@storybook/addon-a11y',
    '@storybook/addon-links',
    '@storybook/addon-themes',
  ],

  /**
   * Force the Vite builder and disable Storybook telemetry for shared usage.
   * @type {{builder: string, disableTelemetry: boolean}}
   */
  core: {
    builder: '@storybook/builder-vite',
    disableTelemetry: true,
  },

  /**
   * Tell Storybook to use the React + Vite framework package.
   * @type {{name: string, options: object}}
   */
  framework: {
    name: '@storybook/react-vite',
    options: {},
  },

  /**
   * Disable automatic docs generation.
   *
   * Storybook will only render documentation pages that are authored
   * explicitly instead of generating them from component metadata.
   *
   * @type {{autodocs: boolean}}
   */
  docs: {
    autodocs: false,
  },

  /**
   * Appends Emulsify branding to the Storybook manager UI.
   *
   * This only affects Storybook's chrome, such as the sidebar, toolbar, and
   * addon panels. It does not affect the iframe where stories actually render.
   *
   * @param {string} head - Existing manager head markup provided by Storybook.
   * @returns {string} Manager head markup with Emulsify additions appended.
   */
  managerHead: (head) => {
    const managerStyles = readOptionalHtmlFragment('./manager-head.css');
    const inlineStyles = managerStyles
      ? `<style id="emulsify-manager-theme">
${managerStyles}
</style>`
      : '';
    const externalManagerHtml = readOptionalHtmlFragment(
      '../../../../config/emulsify-core/storybook/manager-head.html',
    );

    return `${head}
      <link rel="preload" href="${fontUrl}" as="font" type="font/woff2" crossorigin>
      ${themeFont}
      ${inlineStyles}
      ${externalManagerHtml}`;
  },

  /**
   * Appends project-level head markup to the story preview iframe.
   *
   * This is the place for preview-only fonts, scripts, or meta tags that the
   * rendered component output depends on.
   *
   * @param {string} head - Existing preview head markup provided by Storybook.
   * @returns {string} Preview head markup with optional project HTML appended.
   */
  previewHead: (head) => {
    const docsStyles = readOptionalHtmlFragment('./docs-head.css');
    const externalHtml = readOptionalHtmlFragment(
      '../../../../config/emulsify-core/storybook/preview-head.html',
    );

    return `${head}
      ${themeFont}
      <style>${docsStyles}</style>
      ${externalHtml}`;
  },

  viteFinal: createViteFinal(
    ignoredStorybookPreviewOverrides.length
      ? { ...resolvedStorybookEnv, ignoredStorybookPreviewOverrides }
      : resolvedStorybookEnv,
  ),
};

/**
 * Primary Storybook configuration after project overrides have been applied.
 * Project `addons` append to Emulsify defaults unless replacement is requested.
 *
 * @type {StorybookConfig}
 */
const config = await applyStorybookConfigOverrides(
  baseConfig,
  safeConfigOverrides,
  { env: resolvedStorybookEnv },
  includeDocs,
);

export default config;
