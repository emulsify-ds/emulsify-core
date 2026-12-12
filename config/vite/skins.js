/**
 * @file Project skin selection and Sass slot loading.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { coerceToProjectPath, resolveProjectConfig } from './project-config.js';
import {
  firstExistingFile,
  safeReadJson,
  safeRealPath,
} from './utils/fs-safe.js';

const slotPrefix = 'emulsify-skin:';
const emptyScheme = 'emulsify-empty-skin:';
const syntaxByExtension = new Map([
  ['.sass', 'indented'],
  ['.scss', 'scss'],
  ['.css', 'css'],
]);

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
  if (syntaxByExtension.has(extension)) {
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

export function createSkinSlotResolver({
  projectDir = process.cwd(),
  skin,
} = {}) {
  const directory = resolveSkinsDirectory(projectDir);
  const installed = listSkins(projectDir);
  const active =
    skin ?? selectActiveSkin(projectDir, directory, installed).name;
  const roots = skinChain(active, installed).map((name) =>
    safeRealPath(join(directory, name)),
  );

  return (slotPath, { fromImport = false } = {}) => {
    const parts = slotPath.split('/');
    if (
      parts.some((part) => !part || part === '..') ||
      /[\\:\0]/u.test(slotPath)
    ) {
      throw new Error(
        'An Emulsify skin slot needs a path relative to its skin: ' + slotPath,
      );
    }

    for (const root of roots) {
      const file = findStylesheet(join(root, ...parts), fromImport);
      if (!file) continue;
      const realFile = safeRealPath(file);
      if (!coerceToProjectPath(root, realFile)) {
        throw new Error(
          'Emulsify skin slot resolves outside its skin: ' + slotPath,
        );
      }
      return new URL(pathToFileURL(realFile).href);
    }

    return null;
  };
}

export function createSkinImporter(options = {}) {
  const { projectDir = process.cwd() } = options;
  const directory = resolveSkinsDirectory(projectDir);
  const realDirectory = safeRealPath(directory);
  const resolveSlot = createSkinSlotResolver(options);
  const isSkinFile = (file) =>
    coerceToProjectPath(directory, file) ||
    coerceToProjectPath(realDirectory, safeRealPath(file));

  return {
    // Sass only provides the containing file for absolute custom URLs whose
    // scheme is declared here. Real stylesheet URLs keep their file scheme.
    nonCanonicalScheme: 'emulsify-skin',
    canonicalize(url, context = {}) {
      if (url.startsWith(slotPrefix)) {
        const { containingUrl } = context;
        if (
          containingUrl?.protocol === 'file:' &&
          isSkinFile(fileURLToPath(containingUrl.href))
        ) {
          throw new Error(
            'Skin stylesheets load their own files with relative paths. Only slots use emulsify-skin: URLs.',
          );
        }

        const slotPath = decodeURIComponent(url.slice(slotPrefix.length));
        return (
          resolveSlot(slotPath, context) ||
          new URL(emptyScheme + encodeURIComponent(slotPath))
        );
      }

      // Sass presents relative loads from our modules as absolute file URLs.
      if (!url.startsWith('file:')) return null;
      const requested = fileURLToPath(url);
      if (!isSkinFile(requested)) return null;
      const file = findStylesheet(requested, context.fromImport);
      return file ? new URL(pathToFileURL(safeRealPath(file)).href) : null;
    },
    load(url) {
      if (url.protocol === emptyScheme) return { contents: '', syntax: 'scss' };

      const file = fileURLToPath(url.href);
      return {
        contents: readFileSync(file, 'utf8'),
        syntax: syntaxByExtension.get(extname(file)),
        sourceMapUrl: url,
      };
    },
  };
}
