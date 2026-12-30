/** @file Check project package versions against the installed Core manifest. */

import { createRequire } from 'node:module';
import semver from 'semver';
import core from '../../../package.json' with { type: 'json' };
import { makeFinding } from '../lib/findings.js';
import {
  dependencySections,
  readPackageManifest,
} from '../lib/package-json.js';
import { staticPropertyName } from '../lib/story-ast.js';
import { auditNoOpenScripts, testRunner } from './storybook-11-package.js';

const { storybook, typescript } = core.dependencies;
const nodeFloor = semver.minVersion(core.engines.node);
const docs =
  'https://github.com/emulsify-ds/emulsify-core/blob/main/docs/migration-5x.md';
const lockfile =
  'Regenerate the lockfile with npm install after updating package.json.';

const require = createRequire(import.meta.url);
const builtIn =
  'Remove this addon from your dependencies and configuration. Its features are built in.';
const migrations = new Map([
  ['@storybook/addon-essentials', builtIn],
  ['@storybook/addon-interactions', builtIn],
  ['@storybook/addon-controls', builtIn],
  ['@storybook/addon-measure', builtIn],
  ['@storybook/addon-outline', builtIn],
  ['@storybook/addon-toolbars', builtIn],
  [
    '@storybook/addon-actions',
    'Use built-in actions and import from storybook/actions.',
  ],
  [
    '@storybook/addon-viewport',
    'Use the built-in viewport and import presets from storybook/viewport.',
  ],
  [
    '@storybook/addon-backgrounds',
    'Use built-in backgrounds and import from storybook/backgrounds.',
  ],
  ['@storybook/addon-highlight', 'Import from storybook/highlight.'],
  ['@storybook/manager-api', 'Import from storybook/manager-api.'],
  ['@storybook/preview-api', 'Import from storybook/preview-api.'],
  ['@storybook/theming', 'Import from storybook/theming.'],
  [
    '@storybook/blocks',
    'Use @storybook/addon-docs and import from @storybook/addon-docs/blocks.',
  ],
  ['@storybook/test', 'Import from storybook/test.'],
  ['@storybook/experimental-addon-test', 'Migrate to @storybook/addon-vitest.'],
  ['@storybook/experimental-nextjs-vite', 'Migrate to @storybook/nextjs-vite.'],
  ['@storybook/preset-create-react-app', 'Migrate to @storybook/react-vite.'],
  [
    testRunner,
    'Storybook 11 dropped support for this package. Migrate Vite projects to @storybook/addon-vitest.',
  ],
]);

// Keep the synchronous audit fast for projects without scoped Storybook packages.
function isStorybookReleasePackage(name) {
  if (name === 'storybook') return true;
  if (!name.startsWith('@storybook/')) return false;
  return Object.hasOwn(require('storybook/internal/common').versions, name);
}

function checkDependency(dependency, section, manifest) {
  const name = staticPropertyName(dependency);
  const node = dependency.value;
  if (node.type !== 'StringLiteral') return;
  const migration = migrations.get(name);
  const isTypeScript = name === 'typescript';
  if (isTypeScript) {
    if (semver.validRange(node.value) && semver.subset(node.value, typescript))
      return;
  } else if (
    !migration &&
    (node.value === storybook || !isStorybookReleasePackage(name))
  )
    return;

  const target = isTypeScript ? typescript : storybook;
  const action =
    migration ??
    (isTypeScript
      ? `Use a TypeScript version within Core's ${target} range.`
      : `Pin this package to Core's exact Storybook version ${target}.`);

  return makeFinding({
    id: isTypeScript
      ? 'typescript-version-mismatch'
      : 'storybook-version-mismatch',
    severity: 'error',
    filePath: manifest.filePath,
    line: dependency.loc.start.line,
    message: `${section} declares ${name} at "${node.value}". ${action}`,
    details: [lockfile],
    docs,
    ...(!migration && manifest.replaceValue(node, target, lockfile)),
  });
}

/** Report only declared constraints. Projects can rely on Core's installed tools. */
export function auditPackageVersions(context) {
  const manifest = readPackageManifest(context);
  if (!manifest) return [];
  const { sections, filePath, replaceValue } = manifest;
  const findings = [];

  for (const section of dependencySections) {
    for (const dependency of sections.get(section)?.properties || []) {
      const finding = checkDependency(dependency, section, manifest);
      if (finding) findings.push(finding);
    }
  }

  const engine = sections
    .get('engines')
    ?.properties?.find((property) => staticPropertyName(property) === 'node');
  const node = engine?.value;
  if (node?.type === 'StringLiteral' && semver.validRange(node.value)) {
    const minimum = semver.minVersion(node.value);
    if (minimum && semver.lt(minimum, nodeFloor)) {
      findings.push(
        makeFinding({
          id: 'node-engine-mismatch',
          filePath,
          line: engine.loc.start.line,
          message: `engines.node "${node.value}" allows Node.js versions below Core's minimum of ${nodeFloor}. Set it to "${core.engines.node}".`,
          details: [lockfile],
          docs,
          ...replaceValue(node, core.engines.node, lockfile),
        }),
      );
    }
  }

  // The opt-in Storybook 11 check already covers these scripts.
  if (!context.storybook11) findings.push(...auditNoOpenScripts(manifest));
  return findings;
}
