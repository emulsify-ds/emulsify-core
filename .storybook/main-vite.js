import { createRequire } from 'node:module';
import path from 'path';
import { normalizePath, parseSync, transformWithOxc, Visitor } from 'vite';
import viteConfig from '../config/vite/vite.config.js';
import { twigExtensionModuleSpecifiers } from '../config/vite/plugins/twig/extensions.js';
import {
  mergeReactSingletonOptimizeDeps,
  mergeReactSingletonResolve,
} from '../config/vite/utils/react-singleton.js';
import { reportProjectConfigError } from '../config/vite/plugins/reporter/index.js';
import { createDevServerLogger } from '../config/vite/plugins/reporter/vite-logger.js';
import { STORYBOOK_VITE_ASSETS_DIR } from '../config/vite/plugins/assets/storybook-output.js';
import { makeGeneratedDistFilesPlugin } from './main-static-assets.js';
import { makeStorybookSkinsPlugin, SKINS_MODULE_ID } from './skins.js';
import { makeTwigBrowserModulesPlugin } from './twig-browser-modules.js';

const axeRulesModuleId = 'virtual:emulsify-axe-rules';

// Twig glob maps are provided by config/vite/plugins/twig/virtual-twig-globs.js.
const twigVirtualModuleIds = [
  'virtual:emulsify-twig-globs',
  'virtual:emulsify-twig-asset-sources',
  'virtual:emulsify-twig-asset-source-runtime',
  'virtual:emulsify-twig-extension-installers',
];

const storybookRuntimeOptimizeDepsExclude = [
  axeRulesModuleId,
  SKINS_MODULE_ID,
  ...twigVirtualModuleIds,
  '@emulsify/core/storybook/twig/source-function',
  '@emulsify/core/storybook/twig/source',
  '@emulsify/core/storybook/twig/resolver',
];

/**
 * Vite-generated Storybook chunks should not share `/assets` with project
 * static files. Storybook copies staticDirs while the preview build runs, so
 * keeping generated chunks in a separate folder avoids concurrent writers in
 * `.out/assets`.
 *
 * Imported rather than repeated: Core plugins read this value back off the
 * resolved config to tell a Storybook build from a theme build, so the two
 * must never drift.
 *
 * @type {string}
 */
const storybookViteAssetsDir = STORYBOOK_VITE_ASSETS_DIR;

/**
 * Merge Storybook and project optimizeDeps excludes with Core Storybook runtime IDs.
 *
 * Storybook's dependency optimizer runs before normal Vite virtual module
 * resolution. Core's virtual IDs must stay in
 * the Vite module graph so Emulsify's virtual plugins can resolve them.
 *
 * @param {...string[]} excludeLists - Existing optimizeDeps exclude arrays.
 * @returns {string[]} Merged exclude list.
 */
function mergeStorybookRuntimeOptimizeDepsExcludes(...excludeLists) {
  return Array.from(
    new Set([
      ...excludeLists.flatMap((excludeList) =>
        Array.isArray(excludeList) ? excludeList : [],
      ),
      ...storybookRuntimeOptimizeDepsExclude,
    ]),
  );
}

/**
 * Drop Vite's legacy `rollupOptions` alias from an `optimizeDeps` object.
 *
 * Vite 8 installs a compat shim on resolved `optimizeDeps` that defines
 * `rollupOptions` as an *enumerable accessor* forwarding to `rolldownOptions`.
 * Spreading such an object — which is how Storybook's config is merged here —
 * copies the alias out as an ordinary data property. Vite then sees an
 * `optimizeDeps` carrying two distinct objects and logs:
 *
 *   `optimizeDeps.rollupOptions` / `ssr.optimizeDeps.rollupOptions` is
 *   deprecated. Use `optimizeDeps.rolldownOptions` instead.
 *
 * `ssr.optimizeDeps` inherits from `optimizeDeps`, so clearing the alias here
 * settles both. Anything the alias was carrying is folded into
 * `rolldownOptions` rather than discarded, so behavior is unchanged.
 *
 * That deprecation is emitted with `console.warn` rather than through Vite's
 * logger, so it cannot be intercepted downstream — it has to be prevented.
 *
 * @param {object} [optimizeDeps] - Resolved or partial optimizeDeps config.
 * @returns {object} Copy with the alias resolved into `rolldownOptions`.
 */
export function stripRollupOptionsAlias(optimizeDeps) {
  if (!optimizeDeps) return {};

  const { rollupOptions, rolldownOptions, ...rest } = optimizeDeps;
  const resolved = rolldownOptions || rollupOptions;

  return resolved ? { ...rest, rolldownOptions: resolved } : rest;
}

/**
 * Virtual module IDs that must stay external during dependency optimization.
 *
 * @type {RegExp}
 */
const TWIG_VIRTUAL_MODULE_PATTERN =
  /^virtual:emulsify-twig-(?:globs|asset-sources|asset-source-runtime)$/;

/**
 * Keep Emulsify virtual imports out of Storybook dependency prebundles.
 *
 * Vite 8 optimizes dependencies with Rolldown rather than esbuild, so this is a
 * Rolldown plugin using the Rollup-compatible `resolveId` hook. It replaces the
 * previous esbuild `onResolve` plugin, which reached Vite through the
 * deprecated `optimizeDeps.esbuildOptions` escape hatch.
 *
 * @returns {import('rolldown').Plugin} Rolldown plugin for optimizeDeps.
 */
function makeStorybookVirtualModuleOptimizerPlugin() {
  return {
    name: 'emulsify-storybook-virtual-modules',
    resolveId(source) {
      if (
        source !== axeRulesModuleId &&
        source !== SKINS_MODULE_ID &&
        !TWIG_VIRTUAL_MODULE_PATTERN.test(source)
      ) {
        return null;
      }

      // Marking these external leaves them in the module graph for Emulsify's
      // virtual plugins to resolve during the normal Vite pipeline.
      return { id: source, external: true };
    },
  };
}

/**
 * Vite 8 parses .js as plain JavaScript. Lower JSX in project modules before
 * that step, leaving ordinary JS (including HTML strings) untouched.
 *
 * @param {string} projectDir - Root of the consuming project.
 * @returns {import('vite').Plugin} Storybook preview transform.
 */
function makeStorybookJsxPlugin(projectDir) {
  const root = normalizePath(path.resolve(projectDir) + path.sep);
  return {
    name: 'emulsify-storybook-jsx',
    enforce: 'pre',
    transform(code, id) {
      const file = normalizePath(id.split(/[?#]/, 1)[0]);
      if (
        !file.endsWith('.js') ||
        !file.startsWith(root) ||
        file.includes('/node_modules/') ||
        !code.includes('<')
      )
        return null;

      let hasJsx = false;
      const markJsx = () => {
        hasJsx = true;
      };
      const visitor = new Visitor({
        JSXElement: markJsx,
        JSXFragment: markJsx,
      });
      visitor.visit(parseSync(file, code, { lang: 'jsx' }).program);
      if (!hasJsx) return null;

      return transformWithOxc(code, id, {
        lang: 'jsx',
        jsx: { runtime: 'automatic' },
      });
    },
  };
}

/**
 * Compute the preview's default axe rules in Node and serve only the array.
 *
 * @returns {import('vite').Plugin} Plugin providing the serialized rules.
 */
function makeAxeRulesPlugin() {
  const resolvedId = `\0${axeRulesModuleId}`;
  let source;

  return {
    name: 'emulsify-axe-rules',
    resolveId(id) {
      return id === axeRulesModuleId ? resolvedId : null;
    },
    load(id) {
      if (id !== resolvedId) return null;
      if (source !== undefined) return source;

      // Resolve from the preview's location, including nested installs.
      const requireFromPreview = createRequire(
        new URL('./preview.js', import.meta.url),
      );
      const { getRules } = requireFromPreview('axe-core');
      const tags = [
        'wcag2a',
        'wcag2aa',
        'wcag21a',
        'wcag21aa',
        'wcag22aa',
        'best-practice',
      ];
      const rules = getRules().map((rule) => ({
        id: rule.ruleId,
        enabled: tags.some((tag) => rule.tags.includes(tag)),
      }));
      source = `export const axeRules = ${JSON.stringify(rules)};`;
      return source;
    },
  };
}

/**
 * Builds the Storybook Vite config merger.
 *
 * @param {object} resolvedStorybookEnv - Resolved project paths used by Storybook.
 * @returns {Function} Storybook `viteFinal` callback.
 */
export function createViteFinal(resolvedStorybookEnv) {
  return async function viteFinal(config, { configType } = {}) {
    const { createLogger, mergeConfig } = await import('vite');
    const env = resolvedStorybookEnv;
    reportProjectConfigError(env);
    const storybookBuildConfig = config?.build || {};

    // Keep using the `serve` branch of the shared Vite config here. Storybook
    // has historically consumed that branch, while `mode` still reflects
    // whether Storybook is running in development or production.
    const mode = config?.mode || 'development';
    const isStorybookBuild = configType
      ? configType === 'PRODUCTION'
      : mode === 'production';
    const baseViteConfig =
      typeof viteConfig === 'function'
        ? await viteConfig({ command: 'serve', mode, isStorybookBuild })
        : viteConfig;
    const existingDefine = (config && config.define) || {};
    const viteDefine = (baseViteConfig && baseViteConfig.define) || {};

    // Allow Storybook's dev server to read component sources from the project
    // root and any structure override paths used by Emulsify consumers.
    const allowList = new Set([
      ...(config?.server?.fs?.allow || []),
      env.projectDir,
      path.resolve(env.projectDir, 'src'),
      path.resolve(env.projectDir, 'components'),
      path.resolve(env.projectDir, 'dist'),
      ...(Array.isArray(env.projectStructure?.sourceRoots)
        ? env.projectStructure.sourceRoots
        : []),
      ...(Array.isArray(env.componentRoots) ? env.componentRoots : []),
      ...(Array.isArray(env.structureRoots) ? env.structureRoots : []),
      ...(env.namespaceRoots && typeof env.namespaceRoots === 'object'
        ? Object.values(env.namespaceRoots)
        : []),
      ...(Array.isArray(env.projectStructure?.assetRoots)
        ? env.projectStructure.assetRoots
        : []),
    ]);

    // Twig files are loaded through custom resolvers/plugins, so they need to
    // be treated as importable assets by Storybook's Vite pipeline.
    const assetsInclude = Array.from(
      new Set([
        ...(config.assetsInclude || []),
        ...(baseViteConfig.assetsInclude || []),
        '**/*.twig',
      ]),
    );
    // Clear Vite's legacy `rollupOptions` alias before either object is
    // spread, so the merged result never carries both it and `rolldownOptions`.
    const baseOptimizeDeps = stripRollupOptionsAlias(
      baseViteConfig?.optimizeDeps,
    );
    const storybookOptimizeDeps = stripRollupOptionsAlias(config?.optimizeDeps);

    const optimizeDepsInclude = mergeReactSingletonOptimizeDeps(
      baseOptimizeDeps.include,
      storybookOptimizeDeps.include,
      [
        'twig',
        '@emulsify/core/extensions/twig',
        // Keep the project's Twig installer in Vite's source module graph.
        ...twigExtensionModuleSpecifiers(env).filter(
          (id) => !path.isAbsolute(id),
        ),
      ],
    );

    const mergedConfig = mergeConfig(config, {
      ...baseViteConfig,
      resolve: mergeReactSingletonResolve(baseViteConfig, config),
      define: {
        // Preserve shared and Storybook-provided constants, then publish the
        // resolved Emulsify environment to client-side code.
        ...viteDefine,
        ...existingDefine,
        __EMULSIFY_ENV__: JSON.stringify(env),
        'globalThis.__EMULSIFY_ENV__': JSON.stringify(env),
      },
      server: {
        ...(baseViteConfig?.server || {}),
        fs: {
          allow: Array.from(allowList),
        },
      },
      assetsInclude,
      plugins: [
        ...(baseViteConfig?.plugins || []),
        makeStorybookJsxPlugin(env.projectDir),
        makeGeneratedDistFilesPlugin(),
        makeTwigBrowserModulesPlugin(),
        makeStorybookSkinsPlugin(env),
        makeAxeRulesPlugin(),
      ],
      optimizeDeps: {
        ...baseOptimizeDeps,
        ...storybookOptimizeDeps,
        include: optimizeDepsInclude,
        exclude: mergeStorybookRuntimeOptimizeDepsExcludes(
          baseOptimizeDeps.exclude,
          storybookOptimizeDeps.exclude,
        ),
        rolldownOptions: {
          ...(baseOptimizeDeps.rolldownOptions || {}),
          ...(storybookOptimizeDeps.rolldownOptions || {}),
          plugins: [
            ...(baseOptimizeDeps.rolldownOptions?.plugins || []),
            ...(storybookOptimizeDeps.rolldownOptions?.plugins || []),
            makeStorybookVirtualModuleOptimizerPlugin(),
            makeTwigBrowserModulesPlugin(),
          ],
          moduleTypes: {
            ...(baseOptimizeDeps.rolldownOptions?.moduleTypes || {}),
            ...(storybookOptimizeDeps.rolldownOptions?.moduleTypes || {}),
            // Pre-bundle `.js` dependencies as JSX for packages that ship JSX
            // without a `.jsx` extension. Rolldown's `moduleTypes` is the
            // successor to esbuild's `loader` map.
            '.js': 'jsx',
          },
        },
      },
    });

    const mergedOptimizeDeps = stripRollupOptionsAlias(
      mergedConfig.optimizeDeps,
    );

    return {
      ...mergedConfig,

      // Assigned after the merge rather than inside it, because `mergeConfig`
      // deep-merges plain objects and a logger is an object of functions — merging
      // Storybook's with ours would produce a hybrid belonging to neither. Spread
      // last, it simply wins, and it delegates to whatever was already configured
      // so Storybook keeps its prefixes for every message it is allowed to print.
      customLogger: createDevServerLogger({
        baseLogger: mergedConfig.customLogger || createLogger(),
      }),
      build: {
        ...(mergedConfig.build || {}),
        ...(storybookBuildConfig.outDir
          ? { outDir: storybookBuildConfig.outDir }
          : {}),
        assetsDir: storybookViteAssetsDir,
        emptyOutDir: false,
      },
      resolve: mergeReactSingletonResolve(mergedConfig),
      optimizeDeps: {
        // `mergeConfig` walks enumerable keys, so the alias can reappear on the
        // merged result even though both inputs were cleaned above.
        ...mergedOptimizeDeps,
        include: mergeReactSingletonOptimizeDeps(mergedOptimizeDeps.include),
        exclude: mergeStorybookRuntimeOptimizeDepsExcludes(
          mergedOptimizeDeps.exclude,
        ),
        rolldownOptions: {
          ...(mergedOptimizeDeps.rolldownOptions || {}),
          moduleTypes: {
            ...(mergedOptimizeDeps.rolldownOptions?.moduleTypes || {}),
            '.js': 'jsx',
          },
        },
      },
    };
  };
}
