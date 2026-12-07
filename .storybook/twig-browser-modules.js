/**
 * Keep Twig's unused filesystem loader out of Storybook's browser runtime.
 * The same hooks run in Vite builds and Rolldown dependency optimization.
 */
const emptyModuleId = '\0emulsify-twig-browser-empty.cjs';

export function makeTwigBrowserModulesPlugin() {
  return {
    name: 'emulsify-twig-browser-modules',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!/^(?:node:)?(?:fs|path)$/.test(source) || !importer) return null;

      // The nearest node_modules segment identifies the importing package,
      // including nested installs and pnpm layouts, without matching Twig's deps.
      const packagePath = importer
        .replaceAll('\\', '/')
        .split('/node_modules/')
        .slice(1)
        .at(-1);
      return packagePath?.startsWith('twig/') ? emptyModuleId : null;
    },
    load(id) {
      return id === emptyModuleId ? 'module.exports = {};' : null;
    },
  };
}
