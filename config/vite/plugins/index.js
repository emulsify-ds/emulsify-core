/**
 * @file Vite plugin composition for Emulsify.
 *
 * Assembles the shared plugin chain used by Vite and Storybook while delegating
 * each individual plugin concern to focused internal modules.
 */

import { resolve } from 'path';
import { getPlatformAdapter } from '../platforms.js';
import {
  isMirroredComponentPath,
  isStorybookSource,
  resolveProjectStructure,
} from '../project-structure.js';
import { toPosixPath } from '../utils/paths.js';
import { copyAllSrcAssetsPlugin } from './assets/copy-src-assets.js';
import { copyTwigFilesPlugin } from './assets/copy-twig-files.js';
import { cssAssetRebasePlugin } from './assets/css-asset-rebase.js';
import { cssAssetUrlRelativizer } from './assets/css-asset-relativizer.js';
import { developmentCssSourceMapPlugins } from './assets/development-source-maps.js';
import { mirrorComponentsToRoot } from './assets/mirror-components.js';
import { mirroredChunkUrls } from './assets/mirrored-chunk-urls.js';
import { createSourceFileIndex } from './assets/source-file-index.js';
import { stableWatchOutputPlugin } from './assets/stable-watch-output.js';
import { svgSpriteFilePlugin } from './assets/svg-sprite.js';
import { developReporterPlugin } from './reporter/index.js';
import { requireContextCompatPlugin } from './require-context.js';
import { sassGlobImports } from './sass-glob-import.js';
import { virtualTwigExtensionInstallersPlugin } from './twig/extension-installers.js';
import {
  emulsifyTwigModulePlugin,
  makeTwigPluginOptions,
} from './twig/twig-module.js';
import { virtualTwigAssetSourcesPlugin } from './twig/virtual-twig-asset-sources.js';
import { virtualTwigGlobsPlugin } from './twig/virtual-twig-globs.js';
import { makeTwigPlugins } from './twig/vituum-patch.js';
import { yamlModulePlugin } from './yaml-module.js';

/**
 * Create the Vite plugin array used by Emulsify builds.
 *
 * @param {{
 *   projectDir: string,
 *   platform: string,
 *   srcDir: string,
 *   srcExists: boolean,
 *   structureOverrides?: boolean,
 *   developmentBuild?: boolean,
 *   isStorybookBuild?: boolean,
 *   diagnostics?: object
 * }} env - Project environment. When `diagnostics` is present the reporter is
 *   appended for theme build summaries and compact Storybook diagnostics.
 * @returns {import('vite').PluginOption[]} Emulsify Vite plugins.
 */
export function makePlugins(env) {
  const { projectDir, platform } = env;
  const platformAdapter = env.platformAdapter || getPlatformAdapter(platform);
  const structure =
    env.projectStructure ||
    resolveProjectStructure({
      ...env,
      platformAdapter,
    });
  const envWithStructure = { ...env, projectStructure: structure };
  const isMirrored = (fileName) => isMirroredComponentPath(fileName, structure);
  const twigOptions = makeTwigPluginOptions(env);
  const sourceFileIndex =
    env.sourceFileIndex || createSourceFileIndex(structure);

  // In lean-output mode, filled by the rebase plugin and read by the
  // relativizer: published asset path -> where that file actually lives,
  // relative to the project root. It stays empty for self-contained output.
  /** @type {Map<string, string>} */
  const publishedAssetSources = new Map();
  // The subset above that came from Vite copies. An actual CSS rewrite plus
  // membership here authorizes the relativizer to remove a redundant copy.
  /** @type {Set<string>} */
  const removablePublishedAssets = new Set();

  // Shared with the reporter and mirror: files the output and copy plugins
  // dropped this cycle because the bytes on disk already match. The reporter
  // diffs one cycle's bundle against the last, so without this a skipped file
  // would be listed as a deleted one.
  /** @type {Set<string>} */
  const unchangedOutputs = new Set();

  // Filled by the source copy plugins, read and reset by the reporter: copied
  // files never enter Rollup's bundle, so its fingerprint diff cannot see
  // them. A Map deduplicates paths when more than one producer touches the
  // same destination and leaves room for safe pruning to report removals if it
  // is reintroduced later.
  /** @type {Map<string, {kind: 'written'|'removed', bytes?: number}>|undefined} */
  const copiedOutputChanges = env.diagnostics ? new Map() : undefined;
  const developmentCssMaps = developmentCssSourceMapPlugins({
    projectDir,
    developmentBuild: env.developmentBuild,
  });

  const basePlugins = [
    virtualTwigExtensionInstallersPlugin(envWithStructure),
    virtualTwigGlobsPlugin(envWithStructure),
    virtualTwigAssetSourcesPlugin(envWithStructure),

    emulsifyTwigModulePlugin(twigOptions),

    // Generic Twig rendering for dev/preview.
    ...makeTwigPlugins(env, twigOptions),

    // Emit a physical dist/assets/icons.svg sprite.
    svgSpriteFilePlugin({
      include: [
        `${toPosixPath(projectDir)}/assets/icons/**/*.svg`,
        'assets/icons/**/*.svg',
        'src/assets/icons/**/*.svg',
        'src/**/icons/**/*.svg',
      ],
      symbolId: '[name]',
      filter: (file) =>
        env.isStorybookBuild ||
        !isStorybookSource(resolve(projectDir, file), structure),
    }),

    // Sass glob imports preserve existing component stylesheet patterns.
    sassGlobImports(),

    // YAML support lets component metadata import into Vite modules.
    yamlModulePlugin(),

    // Legacy Storybook stories may still enumerate assets with require.context.
    requireContextCompatPlugin(),

    // Capture Vite's combined Sass/PostCSS map before Core changes asset URLs.
    // Vite's extracted-CSS build path discards this map unless Core retains it.
    developmentCssMaps.capture,

    // Repair CSS asset URLs Vite could not resolve. Ordering against the
    // relativizer below is load-bearing: this normalizes URLs to `/assets/...`
    // and either emits an output asset or records its source-tree location;
    // only then can the relativizer select and calculate the final target.
    cssAssetRebasePlugin({
      env: envWithStructure,
      diagnostics: env.diagnostics,
      publishedAssetSources,
      removablePublishedAssets,
    }),

    // Point CSS asset URLs at the file each one names, relative to the
    // stylesheet's own location on disk.
    cssAssetUrlRelativizer({
      assetsRoot: 'assets',
      env: envWithStructure,
      publishedAssetSources,
      removablePublishedAssets,
    }),

    // Pair each direct stylesheet entry with its finalized watch-build asset.
    // This must run after URL rewriting and before stable-output comparison.
    developmentCssMaps.emit,

    // Last of the CSS chain: once the text is final, an unchanged stylesheet is
    // dropped rather than rewritten, so a watch rebuild does not send HMR
    // updates for stylesheets the edit never touched.
    stableWatchOutputPlugin({
      projectDir,
      mirrorComponentOutput: structure.mirrorComponentOutput,
      isMirrored,
      unchangedOutputs,
    }),
  ];

  return [
    ...basePlugins,

    // Copy Twig templates and component metadata beside compiled assets.
    copyTwigFilesPlugin({
      structure,
      unchangedOutputs,
      sourceFileIndex,
      diagnostics: env.diagnostics,
      outputChanges: copiedOutputChanges,
    }),

    // Copy every non-code asset under src with the same routing.
    copyAllSrcAssetsPlugin({
      structure,
      unchangedOutputs,
      publishedAssetSources,
      sourceFileIndex,
      diagnostics: env.diagnostics,
      outputChanges: copiedOutputChanges,
    }),

    ...(structure.mirrorComponentOutput
      ? [mirroredChunkUrls({ projectDir, isMirrored })]
      : []),

    // Move Drupal SDC output from staging to the project component directory.
    mirrorComponentsToRoot({
      enabled: structure.mirrorComponentOutput,
      projectDir,
      isMirrored,
      structure,
      unchangedOutputs,
      overlappingSourceRoot: structure.SDC
        ? structure.overlappingComponentRoot
        : undefined,
      developmentBuild: env.developmentBuild,
      diagnostics: env.diagnostics,
    }),

    // Summarize theme builds in both modes; keep Storybook diagnostics compact.
    ...(env.diagnostics
      ? [
          developReporterPlugin({
            env,
            diagnostics: env.diagnostics,
            unchangedOutputs,
            copiedOutputChanges,
          }),
        ]
      : []),
  ];
}
