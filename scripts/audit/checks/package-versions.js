/** @file Check project package versions against the installed Core manifest. */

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

function checkDependency(dependency, section, manifest) {
  const name = staticPropertyName(dependency);
  const node = dependency.value;
  if (node.type !== 'StringLiteral') return;
  const isTypeScript = name === 'typescript';
  if (isTypeScript) {
    if (semver.validRange(node.value) && semver.subset(node.value, typescript))
      return;
  } else if (
    (name !== 'storybook' && !name.startsWith('@storybook/')) ||
    node.value === storybook
  )
    return;

  // The discontinued test runner has its own version line and no 11.x release.
  const manual = name === testRunner;
  const target = isTypeScript ? typescript : storybook;
  const action = manual
    ? 'Storybook 11 dropped support for this package. Migrate to the Vitest addon.'
    : isTypeScript
      ? `Use a TypeScript version within Core's ${target} range.`
      : `Pin this package to Core's exact Storybook version ${target}.`;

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
    ...(!manual && manifest.replaceValue(node, target, lockfile)),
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
