import { realpathSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import scss from 'postcss-scss';
import { normalizePath } from 'vite';
import {
  createSkinSlotResolver,
  findBesideSkinRoot,
  listSkins,
  resolveActiveSkin,
  resolveSkinsDirectory,
} from '../config/vite/skins.js';
import {
  isSameOrInsideDir,
  walkFiles,
} from '../config/vite/plugins/assets/source-file-index.js';
import { safeExists, safeReadFile } from '../config/vite/utils/fs-safe.js';

export const SKINS_MODULE_ID = 'virtual:emulsify-skins';
const resolvedSkinsModule = `\0${SKINS_MODULE_ID}`;
const skinStylesQuery = '?inline&emulsify-skin';
const skinUrl = /^(['"])emulsify-skin:([^'"]+)\1/;
const skinStylesheet = /\.(?:css|sass|scss)$/;

function discoverSlots(componentRoots, isSkinDirectory) {
  const slots = [];
  const files = new Set();
  for (const root of componentRoots) {
    if (isSkinDirectory(root)) continue;
    for (const file of walkFiles(root, { shouldSkipDir: isSkinDirectory })) {
      if (!file.endsWith('.scss') || files.has(file)) continue;
      const source = safeReadFile(file);
      if (!source.includes('emulsify-skin:')) continue;

      scss
        .parse(source, { from: file })
        .walkAtRules(/^(use|forward|import)$/, (rule) => {
          const slotPath = skinUrl.exec(rule.params)?.[2];
          if (!slotPath) return;
          slots.push({ path: decodeURIComponent(slotPath), file });
          files.add(file);
        });
    }
  }

  slots.sort((a, b) => (a.path > b.path) - (a.path < b.path));
  return { slots, files };
}

function browserModule(skins, activeSkin, requests) {
  const loaders = [...requests].map(
    ([name, request]) =>
      `[${JSON.stringify(name)}, () => import(${JSON.stringify(request)})]`,
  );
  const installed = JSON.stringify(
    skins.map(({ name }) => name).join(', ') || '(none)',
  );

  return `
export const activeSkin = ${JSON.stringify(activeSkin)};
export const skins = ${JSON.stringify(skins)};
const loaders = new Map([${loaders.join(',')}]);

export async function loadSkinStyles(name) {
  if (name === 'none') return '';
  const load = loaders.get(name);
  if (!load) {
    throw new Error('Unknown Emulsify skin "' + name + '". Installed skins: ' + ${installed} + '.');
  }
  return (await load()).default;
}
`;
}

/**
 * Assemble each skin into a Vite-compiled inline CSS module. An absolute SCSS
 * id gives Vite a base for Sass/asset resolution and `?inline` exports the
 * compiled text without inserting the stylesheet into the preview.
 */
export function makeStorybookSkinsPlugin({ projectDir, componentRoots }) {
  const skinsDirectory = resolveSkinsDirectory(projectDir);
  const skins = listSkins(projectDir);
  const installedNames = new Set(skins.map(({ name }) => name));
  const isSkinDirectory = (path) =>
    isSameOrInsideDir(path, skinsDirectory) ||
    findBesideSkinRoot(path, installedNames, projectDir);
  // Match Vite's canonical project root even when Windows supplies an 8.3 path.
  // The synthetic SCSS files do not exist, so resolve their parent instead.
  const styleDirectory = skins.length
    ? realpathSync.native(skinsDirectory)
    : skinsDirectory;
  const requests = new Map();
  const styles = new Map();
  for (const [index, { name }] of skins.entries()) {
    const request = `virtual:emulsify-skin-styles/${index}`;
    const file = join(styleDirectory, `emulsify-skin-${index}.scss`);
    requests.set(name, request);
    styles.set(request, { file, name });
  }

  const styleId = ({ file }) => normalizePath(file) + skinStylesQuery;
  const stylesById = new Map(
    [...styles.values()].map((style) => [styleId(style), style]),
  );
  let discovered;
  let reportedRestart = false;

  return {
    name: 'emulsify-storybook-skins',
    resolveId(id) {
      if (id === SKINS_MODULE_ID) return resolvedSkinsModule;
      const style = styles.get(id);
      return style ? styleId(style) : null;
    },
    load(id) {
      if (id === resolvedSkinsModule) {
        return browserModule(
          skins,
          resolveActiveSkin(projectDir).name,
          requests,
        );
      }

      const style = stylesById.get(id);
      if (!style) return null;
      discovered ??= discoverSlots(componentRoots, isSkinDirectory);
      for (const file of discovered.files) this.addWatchFile(file);
      const resolveSlot = createSkinSlotResolver({
        projectDir,
        skin: style.name,
      });
      const modulePaths = new Set();
      for (const { path, file } of discovered.slots) {
        const url = resolveSlot(path, { containingUrl: pathToFileURL(file) });
        if (url) modulePaths.add(fileURLToPath(url));
      }
      return [...modulePaths]
        .map((path, index) => {
          const loadPath = `./${normalizePath(relative(dirname(style.file), path))}`;
          return `@use ${JSON.stringify(loadPath).replaceAll('#{', '\\#{')} as skin_${index};`;
        })
        .join('\n');
    },
    hotUpdate({ type, file, server }) {
      if (
        file.endsWith('.scss') &&
        componentRoots.some((root) => isSameOrInsideDir(file, root))
      ) {
        discovered = undefined;
      }
      if (reportedRestart) return;

      const skinPath = relative(skinsDirectory, file);
      const [root, item, ...nested] = skinPath.split(sep);
      const inSkin = Boolean(
        root && item && isSameOrInsideDir(file, skinsDirectory),
      );
      const metadataChanged =
        skinPath === 'skins.json' ||
        (inSkin && item === 'skin.json' && nested.length === 0) ||
        (relative(projectDir, file) === 'project.emulsify.json' &&
          safeExists(skinsDirectory));
      const modulesChanged =
        type !== 'update' &&
        skinStylesheet.test(file) &&
        (inSkin ||
          (findBesideSkinRoot(file, installedNames, projectDir) &&
            componentRoots.some((root) => isSameOrInsideDir(file, root))));
      if (metadataChanged || modulesChanged) {
        reportedRestart = true;
        server.config.logger.warn(
          '[emulsify] Skin configuration or files changed. Restart Storybook to refresh the available skins.',
        );
      }
    },
  };
}
