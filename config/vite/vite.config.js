/**
 * @file Vite configuration for Emulsify.
 * @see https://vite.dev/config/
 *
 * @overview
 * This configuration wires Emulsify's Vite build in a few clear steps:
 *
 *  1. Resolve the build environment (paths, platform flags) via {@link resolveEnvironment}.
 *  2. Build the Rollup/Vite entries map with {@link buildInputs}.
 *  3. Load optional project extensions (extra plugins and/or a config patcher)
 *     from `config/emulsify-core/vite/plugins.*` via {@link loadProjectExtensions}.
 *  4. Assemble a base Vite config and optionally let the project extend/override
 *     parts of it by returning a patch object from `extendConfig(...)`.
 *
 * Notes:
 * - `vite build --watch` emits external JS and CSS maps while one-shot
 *   production builds ship neither. Vite discards maps when it extracts CSS as
 *   an asset, so Core captures the Sass/PostCSS map before URL rewriting and
 *   attaches it to the finalized stylesheet. URL rewrites preserve source
 *   lines, though a changed URL length can shift columns inside that value.
 * - JS and CSS stay unminified during `vite build --watch` so generated output
 *   remains readable. One-shot builds keep Vite's production minification.
 * - CSS assets keep their path and drop the internal `__style` suffix if present.
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { escape } from 'glob';
import { createLogger, defineConfig, mergeConfig } from 'vite';

import { resolveEnvironment } from './environment.js';
import { makePlugins } from './plugins.js';
import { buildInputs, cssAssetFileName } from './entries.js';
import { createSourceFileIndex } from './plugins/assets/source-file-index.js';
import { createDiagnosticsCollector } from './plugins/reporter/diagnostics.js';
import {
  createSassOptions,
  shouldQuietSass,
} from './plugins/reporter/sass-logger.js';
import {
  createReporterLogger,
  isVerbose,
} from './plugins/reporter/vite-logger.js';
import { isWatchInvocation } from './plugins/reporter/watch-mode.js';
import { coerceToProjectPath } from './project-config.js';
import {
  findSourceRoot,
  relativeFrom,
  sourceAssetOutputPath,
} from './project-structure.js';
import { loadProjectExtensions } from './project-extensions.js';
import { createSkinImporter } from './skins.js';
import { resolveAssetRoots } from './utils/asset-roots.js';
import { toPosixPath } from './utils/paths.js';
import { mergeReactSingletonResolve } from './utils/react-singleton.js';

// Vite 8 forwards polling options to Rolldown but drops Chokidar's ignore
// list. Filter the native watcher itself, keeping linked packages watchable
// at their real paths outside node_modules.
function watchExclusions({ root, cacheDir, build }, structure) {
  // Vite normally caches under node_modules, falling back to .vite in a
  // standalone project without a package or a node_modules directory.
  const cache =
    cacheDir ||
    (existsSync(resolve(root, 'package.json')) ||
    existsSync(resolve(root, 'node_modules'))
      ? 'node_modules/.vite'
      : '.vite');
  const directories = [resolve(root, cache), resolve(root, build.outDir)];
  // Project structure already rules out mirrors that overlap source roots.
  if (structure.mirrorComponentOutput) {
    directories.push(
      resolve(structure.projectDir, structure.output.components),
    );
  }

  return [
    '**/node_modules/**',
    '**/.git/**',
    ...directories.map(
      (dir) =>
        escape(toPosixPath(dir), {
          windowsPathsNoEscape: true,
          magicalBraces: true,
        }) + '/**',
    ),
  ];
}

async function createViteConfig({ command, isStorybookBuild = false } = {}) {
  /**
   * Environment details for this build (project paths, platform, flags).
   * @typedef {Object} EmulsifyEnv
   * @property {string} projectDir - Absolute project root.
   * @property {string} srcDir - Absolute source directory (`src/` if present, otherwise `components/`).
   * @property {boolean} srcExists - Whether `src/` exists in the project.
   * @property {string} platform - Deployment platform (e.g., `"drupal"`).
   * @property {boolean} [SDC] - Single Directory Components toggle, if available.
   * @property {boolean} [structureOverrides] - Whether component structure overrides are enabled.
   * @property {string[]} [structureRoots] - Override roots, if provided.
   * @property {boolean} [assetRebase] - Whether unresolved CSS asset URLs are repaired.
   * @property {boolean} [selfContainedOutput] - Whether project assets remain in the output.
   * @property {object} [platformAdapter] - Active platform behavior adapter.
   * @property {boolean} [developmentBuild] - Whether this is the long-running develop build.
   */

  /** @type {EmulsifyEnv} */
  const env = resolveEnvironment();
  const sourceFileIndex = createSourceFileIndex(env.projectStructure);
  const assetRoots = resolveAssetRoots(env, { existingOnly: false }).map(
    (directory) => ({ name: 'assets', directory }),
  );

  // Watch mode controls compilation settings and quiet logging. Theme builds
  // share the banner and summary in both modes; static Storybook builds keep
  // compact diagnostics.
  const watching = isWatchInvocation();

  // The collector is shared by the build summary and strict asset checks.
  // Storybook's static build receives the same diagnostics without a second
  // theme banner or project summary.
  const diagnostics = createDiagnosticsCollector();
  const envWithSourceFileIndex = {
    ...env,
    sourceFileIndex,
    diagnostics,
    developmentBuild: watching,
    isStorybookBuild,
  };

  // `vite build` and `vite build --watch` both resolve `command: 'build'`.
  // Storybook pins `serve` for both of its commands, so its Vite adapter
  // supplies the separate static-build signal. Raw verbose output still needs
  // the wrapper: it passes the notice through while retaining a copy for
  // strict asset mode.
  const captureViteNotices =
    !watching && (command === 'build' || isStorybookBuild);

  // Build the Rollup/Vite entry map: keys encode output paths, values source files.
  /** @type {Record<string, string>} */
  const entries = buildInputs({
    projectDir: env.projectDir,
    srcDir: env.srcDir,
    srcExists: env.srcExists,
    isDrupal: env.platform === 'drupal',
    SDC: env.SDC,
    structureOverrides: env.structureOverrides,
    structureRoots: env.structureRoots,
    structureImplementations: env.structureImplementations,
    projectStructure: env.projectStructure,
    sourceFileIndex,
  });

  // Load optional project-provided plugins and config patches.
  /**
   * @type {{
   *   projectPlugins: import('vite').PluginOption[],
   *   extendConfig?: (base: import('vite').UserConfig, ctx: { env: EmulsifyEnv }) => Promise<import('vite').UserConfig>
   * }}
   */
  const { projectPlugins, extendConfig } = await loadProjectExtensions({
    env,
  });

  // Assemble the base config before applying project extensions.
  /** @type {import('vite').UserConfig} */
  const base = {
    // Treat the current working directory as the root.
    root: process.cwd(),

    // Core plugin set + project-provided plugins (if any).
    plugins: [...makePlugins(envWithSourceFileIndex), ...projectPlugins],

    // Quieting `develop` takes two independent switches, because the output has
    // two independent sources.
    //
    // 1. `logLevel` gates Vite's build reporter, which is a native Rolldown
    //    plugin. Vite reads `config.logLevel` directly when constructing it and
    //    passes a `logInfo` callback only when the level admits info. Rolldown's
    //    Rust side registers its Transform, BuildStart, BuildEnd, RenderChunk,
    //    WriteBundle, and GenerateBundle hooks only when that callback exists,
    //    so raising the level does not merely hide the report — it stops
    //    Rolldown instrumenting transforms and computing gzip sizes at all.
    //    That removes the `transforming (N)` progress line, `N modules
    //    transformed.`, `rendering chunks...`, `computing gzip size...`, and the
    //    per-file asset table, and makes every rebuild cheaper.
    //
    //    The progress line is the one that matters most for legibility: Rolldown
    //    writes it from Rust with a `\x1b[2K\r` prefix and no trailing newline,
    //    which is what collides with Storybook's output when `concurrently`
    //    merges both streams onto one pipe. Nothing on the JavaScript side can
    //    intercept it, so `logLevel` is the only lever that removes it.
    //
    // 2. `customLogger` gates Vite's own JavaScript chatter — `building client
    //    environment...`, `build started...`, `watching for file changes...`,
    //    and `built in Nms.` — and routes unresolved CSS asset URLs into the
    //    diagnostics collector so they are summarized rather than printed
    //    mid-build. The reporter writes straight to stdout rather than through
    //    this logger, so its own output survives the higher level, and warnings
    //    and errors still come through.
    //
    // Neither switch substitutes for the other: `createLogger` returns a
    // supplied `customLogger` verbatim and never consults the level, while the
    // build reporter consults the level and never consults the logger.
    // `build.reportCompressedSize` is deliberately left alone; it suppresses
    // only the gzip column, and the table it belongs to is already gone.
    //
    // A one-shot build takes only the second switch. `logLevel: 'warn'` is what
    // stops Rolldown instrumenting transforms, so setting it there would delete
    // the module count and the per-file asset table from `npm run build` — the
    // one command whose output people actually read. The comment above already
    // establishes the two are independent, and this relies on that: the logger
    // captures the unresolved-URL notices, the reporter prints them back as one
    // block, and Rolldown's report is untouched.
    ...(watching
      ? {
          logLevel: isVerbose() ? 'info' : 'warn',
          customLogger: createReporterLogger(
            diagnostics,
            createLogger(isVerbose() ? 'info' : 'warn'),
          ),
        }
      : captureViteNotices
        ? { customLogger: createReporterLogger(diagnostics, createLogger()) }
        : {}),

    // Keep React-based story helpers on the consumer project's React singleton.
    resolve: mergeReactSingletonResolve(),

    // Ask Sass/PostCSS for maps. Vite uses them directly in its dev server.
    // Core's development map plugins retain them for extracted watch-build CSS.
    dev: { sourcemap: { css: true } },

    css: {
      // Route Sass warnings into the diagnostics collector instead of letting
      // Dart Sass print a formatted block per occurrence. The reporter prints
      // one deduplicated tally per develop session or standalone Storybook
      // build, so the debt stays visible without the repetition.
      // `shouldQuietSass` owns which invocations get this.
      preprocessorOptions: {
        scss: {
          importers: [createSkinImporter({ projectDir: env.projectDir })],
          ...(shouldQuietSass({ watching, command, verbose: isVerbose() })
            ? createSassOptions(diagnostics)
            : {}),
        },
      },
    },

    build: {
      // Clean the output directory before building. Vite re-empties it on every
      // watch rebuild, not just the first, which rewrites stylesheets no edit
      // touched; `stableWatchOutputPlugin` turns that off once the develop
      // loop's first cycle has produced a clean tree.
      emptyOutDir: true,

      // All outputs are written into ./dist/
      outDir: 'dist/',

      // Keep source maps available to the develop watcher without shipping
      // them in one-shot production builds. Core bridges the extracted-CSS gap
      // left by Vite; see the file header.
      sourcemap: watching,

      // Readable generated JavaScript plus its source map makes the watch
      // output useful on both sides of devtools. Production retains Vite's
      // default minification behavior through the explicit TRUE value.
      minify: !watching,

      // Keep development styles readable as well as mapped. One-shot
      // `vite build`, `storybook build`, and release fixtures still minify, so
      // nothing a platform ships changes.
      cssMinify: !watching,

      rollupOptions: {
        // Multi-entry input map constructed above.
        input: entries,

        // Keep file names deterministic and strip the internal CSS key suffix.
        output: {
          entryFileNames: '[name].js',

          /**
           * Decide asset filenames. Normalizes `.css` paths and removes the `__style`
           * suffix used to avoid name collisions in entry keys.
           * @param {import('rollup').PreRenderedAsset} assetInfo
           * @returns {string}
           */
          assetFileNames: (assetInfo) => {
            const file = assetInfo.name || assetInfo.fileName || '';
            if (file.endsWith('.css')) {
              // Drop the CSS key suffix used to avoid JS/CSS entry collisions.
              return cssAssetFileName(file);
            }
            const [original] = Array.isArray(assetInfo.originalFileNames)
              ? assetInfo.originalFileNames
              : assetInfo.originalFileName
                ? [assetInfo.originalFileName]
                : [];
            const source =
              original &&
              coerceToProjectPath(env.projectDir, toPosixPath(original));
            if (source) {
              const projectPath = relativeFrom(source, env.projectDir);
              if (isStorybookBuild) return projectPath;

              // Vite emits imported files independently of Core's static
              // copy pass. Use the same destination for both.
              const output = sourceAssetOutputPath(
                source,
                env.projectStructure,
              );
              if (output) return output;
              const assetRoot = findSourceRoot(source, assetRoots);
              if (assetRoot)
                return 'assets/' + relativeFrom(source, assetRoot.directory);
              return projectPath.replace(/^src\//, '');
            }
            return 'assets/[name][extname]';
          },
        },
      },
    },

    // Dev server tweaks; disable polling by default for performance.
    server: {
      watch: { usePolling: false },
    },
  };

  // Let project extensions patch the final Vite config.
  /** @type {import('vite').UserConfig} */
  const extensionPatch =
    typeof extendConfig === 'function'
      ? (await extendConfig(base, { env })) || {}
      : {};
  const patched =
    typeof extendConfig === 'function'
      ? mergeConfig(base, extensionPatch)
      : base;

  // Even an empty watch object starts a persistent build. Merge exclusions
  // only after extensions have chosen their watch options and output paths.
  if (!watching && !patched.build?.watch) return patched;

  // An extension can enable watch without a CLI flag. Supply the development
  // defaults in that case, preserving any explicit compilation choices.
  const extensionBuild = extensionPatch.build || {};
  return mergeConfig(patched, {
    build: {
      watch: { exclude: watchExclusions(patched, env.projectStructure) },
      ...(!watching && {
        sourcemap: extensionBuild.sourcemap ?? true,
        minify: extensionBuild.minify ?? false,
        cssMinify: extensionBuild.cssMinify ?? false,
      }),
    },
  });
}

export default defineConfig(createViteConfig);
