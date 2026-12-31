/**
 * @file Project skin selection and Sass slot loading.
 */

import { readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { coerceToProjectPath, resolveProjectConfig } from './project-config.js';
import {
  firstExistingFile,
  safeReadJson,
  safeRealPath,
} from './utils/fs-safe.js';

const slotPrefix = 'emulsify-skin:';
const emptyStylesheet = new URL('./empty-skin.scss', import.meta.url);
const stylesheetExtensions = new Set(['.sass', '.scss', '.css']);

export function resolveSkinsDirectory(projectDir) {
  const src = resolve(projectDir, 'src');
  return statSync(src, { throwIfNoEntry: false })?.isDirectory()
    ? join(src, 'skins')
    : resolve(projectDir, 'skins');
}

export function listSkins(projectDir = process.cwd()) {
  const directory = resolveSkinsDirectory(projectDir);
  if (!statSync(directory, { throwIfNoEntry: false })?.isDirectory()) return [];

  const skins = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === 'none') continue;
    const { data } = safeReadJson(join(directory, entry.name, 'skin.json'));
    if (data?.name !== entry.name) continue;

    const skin = {
      name: data.name,
      label:
        typeof data.label === 'string' && data.label.trim()
          ? data.label
          : data.name,
    };
    if (typeof data.extends === 'string' && data.extends.trim()) {
      skin.extends = data.extends.trim();
    }
    skins.push(skin);
  }

  return skins.sort(
    (a, b) => a.label.localeCompare(b.label) || a.name.localeCompare(b.name),
  );
}

/** Return the closest `skins/<installed-name>` ancestor of a source path. */
export function findBesideSkinRoot(file, installedNames, projectDir) {
  if (!installedNames.size) return undefined;
  const projectRoot = resolve(projectDir);
  let folder = coerceToProjectPath(projectRoot, file);
  while (folder && folder !== projectRoot) {
    const parent = dirname(folder);
    if (
      parent !== projectRoot &&
      basename(parent) === 'skins' &&
      installedNames.has(basename(folder))
    ) {
      return folder;
    }
    folder = parent;
  }
  return undefined;
}

function selectActiveSkin(projectDir, directory, installed) {
  const overrides = [
    ['EMULSIFY_SKIN', process.env.EMULSIFY_SKIN],
    [
      'system.skin',
      resolveProjectConfig(projectDir).projectConfig.system?.skin,
    ],
    ['skins.json', safeReadJson(join(directory, 'skins.json')).data?.default],
  ];

  for (const [source, value] of overrides) {
    if (typeof value === 'string' && value.trim()) {
      return { name: value.trim(), source };
    }
  }

  return installed.length === 1
    ? { name: installed[0].name, source: 'only-installed' }
    : { name: 'none', source: 'none' };
}

function skinChain(name, installed) {
  if (name === 'none') return [];

  const names = new Map(installed.map((skin) => [skin.name, skin]));
  const seen = new Set();
  const choices = installed.map((skin) => skin.name).join(', ') || '(none)';
  let current = name;

  while (current) {
    const skin = names.get(current);
    if (!skin) {
      const message = seen.size
        ? 'Skin "' +
          [...seen].at(-1) +
          '" extends missing skin "' +
          current +
          '".'
        : 'Unknown Emulsify skin "' + current + '".';
      throw new Error(message + ' Installed skins: ' + choices + '.');
    }
    if (seen.has(current)) {
      throw new Error(
        'Emulsify skin inheritance cycle: ' +
          [...seen, current].join(' -> ') +
          '. Installed skins: ' +
          choices +
          '.',
      );
    }

    seen.add(current);
    current = skin.extends;
  }

  return [...seen];
}

export function resolveActiveSkin(projectDir = process.cwd()) {
  const installed = listSkins(projectDir);
  const active = selectActiveSkin(
    projectDir,
    resolveSkinsDirectory(projectDir),
    installed,
  );
  skinChain(active.name, installed);
  return active;
}

function stylesheetCandidates(file) {
  return [join(dirname(file), '_' + basename(file)), file].filter((candidate) =>
    firstExistingFile([candidate]),
  );
}

function uniqueStylesheet(candidates, requested) {
  if (candidates.length > 1) {
    throw new Error(
      'Ambiguous Sass stylesheet "' + requested + '": ' + candidates.join(', '),
    );
  }
  return candidates[0];
}

function findStylesheet(file, fromImport) {
  const extension = extname(file);
  const withExtensions = (stem) => {
    const sassFiles = ['.sass', '.scss'].flatMap((suffix) =>
      stylesheetCandidates(stem + suffix),
    );
    return sassFiles.length ? sassFiles : stylesheetCandidates(stem + '.css');
  };

  // Sass resolves partials and full files at the same precedence. Explicit
  // extensions narrow the search, Sass files take priority over CSS, and index
  // files are considered after files with the requested basename.
  if (stylesheetExtensions.has(extension)) {
    const importOnly = file.slice(0, -extension.length) + '.import' + extension;
    return (
      (fromImport &&
        uniqueStylesheet(stylesheetCandidates(importOnly), file)) ||
      uniqueStylesheet(stylesheetCandidates(file), file)
    );
  }

  const index = join(file, 'index');
  return (
    (fromImport && uniqueStylesheet(withExtensions(file + '.import'), file)) ||
    uniqueStylesheet(withExtensions(file), file) ||
    (fromImport && uniqueStylesheet(withExtensions(index + '.import'), file)) ||
    uniqueStylesheet(withExtensions(index), file)
  );
}

// Sass uses native paths, which expand Windows short directory names.
// Keep the original paths for Sass requests so symlinked projects still share modules.
function realSkinPath(file) {
  try {
    return realpathSync.native(file);
  } catch {
    return safeRealPath(file);
  }
}

export function createSkinSlotResolver({
  projectDir = process.cwd(),
  skin,
} = {}) {
  const directory = resolveSkinsDirectory(projectDir);
  const realDirectory = realSkinPath(directory);
  const realProject = realSkinPath(projectDir);
  const installed = listSkins(projectDir);
  const installedNames = new Set(installed.map(({ name }) => name));
  const active =
    skin ?? selectActiveSkin(projectDir, directory, installed).name;
  const roots = skinChain(active, installed).map((name) => {
    const path = join(directory, name);
    return { name, path, realPath: realSkinPath(path) };
  });

  function slotDirectory(slotPath, containingUrl) {
    if (containingUrl?.protocol !== 'file:') {
      return dirname(join(dirname(directory), slotPath));
    }

    const file = fileURLToPath(containingUrl.href);
    const realFile = realSkinPath(file);
    if (
      coerceToProjectPath(directory, file) ||
      coerceToProjectPath(realDirectory, realFile) ||
      findBesideSkinRoot(file, installedNames, projectDir) ||
      findBesideSkinRoot(realFile, installedNames, realProject)
    ) {
      throw new Error(
        'Skin stylesheets load their own files with relative paths. Only slots use emulsify-skin: URLs.',
      );
    }
    if (
      coerceToProjectPath(projectDir, file) ||
      coerceToProjectPath(realProject, realFile)
    ) {
      return dirname(file);
    }
    return undefined;
  }

  return (
    slotPath,
    { containingUrl, fromImport = false, resolveBySass = false } = {},
  ) => {
    const parts = slotPath.split('/');
    if (
      parts.some((part) => !part || part === '..') ||
      /[\\:\0]/u.test(slotPath)
    ) {
      throw new Error(
        'An Emulsify skin slot needs a path relative to its skin: ' + slotPath,
      );
    }

    const slotDir = slotDirectory(slotPath, containingUrl);
    for (const { name, path, realPath } of roots) {
      const besideRequest = slotDir
        ? join(slotDir, 'skins', name, parts.at(-1))
        : undefined;
      const beside = besideRequest && findStylesheet(besideRequest, fromImport);
      const packageRequest = join(path, ...parts);
      const packaged = findStylesheet(packageRequest, fromImport);
      if (beside && packaged) {
        throw new Error(
          `Skin "${name}" has two modules for slot "${slotPath}": ${beside} and ${packaged}.`,
        );
      }

      const file = beside || packaged;
      if (!file) continue;

      // Resolve the slot directory but preserve the named skin boundary. A
      // symlink on either "skins" or the skin name must stay inside it too.
      const allowedRoot = beside
        ? join(realSkinPath(slotDir), 'skins', name)
        : realPath;
      const realFile = realSkinPath(file);
      if (!coerceToProjectPath(allowedRoot, realFile)) {
        throw new Error(
          'Emulsify skin slot resolves outside its skin: ' + slotPath,
        );
      }

      // Let Sass apply its own partial and import-only lookup with the
      // project's original path spelling to retain canonical module identity.
      const request = beside ? besideRequest : packageRequest;
      return new URL(pathToFileURL(resolveBySass ? request : realFile).href);
    }

    return null;
  };
}

export function createSkinImporter(options = {}) {
  const resolveSlot = createSkinSlotResolver(options);

  return {
    findFileUrl(url, { containingUrl, fromImport } = {}) {
      if (!url.startsWith(slotPrefix)) return null;
      const slotPath = decodeURIComponent(url.slice(slotPrefix.length));
      return (
        resolveSlot(slotPath, {
          containingUrl,
          fromImport,
          resolveBySass: true,
        }) ?? emptyStylesheet
      );
    },
  };
}
