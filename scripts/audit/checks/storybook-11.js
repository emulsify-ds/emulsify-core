/**
 * @file Run opt-in Storybook 11 checks on project stories and overrides.
 */

import { extname, resolve } from 'node:path';
import {
  createAuditFixTargetChecker,
  STORYBOOK_OVERRIDE_PATHS,
} from '../fix.js';
import {
  cachedReadFile,
  collectRootedProjectFiles,
  DEFAULT_IGNORES,
  TEST_CODE_GLOB,
} from '../lib/files.js';
import { makeFinding } from '../lib/findings.js';
import { parseStoryModule } from '../lib/story-ast.js';
import { readStorybook11Package } from './storybook-11-package.js';
import { auditStorybook11Parameters } from './storybook-11-parameters.js';
import { auditStorybook11Usage } from './storybook-11-usage.js';

const docs =
  'https://github.com/storybookjs/storybook/blob/v11.0.3/MIGRATION.md#from-version-10x-to-1100';

/**
 * Check Storybook inputs, project source imports, and the package manifest.
 *
 * @param {object} context - Audit context with story files and project roots.
 * @returns {object[]} Storybook 11 readiness warnings.
 */
export function auditStorybook11({
  projectDir,
  sourceRoots,
  storyFiles,
  codeFiles,
}) {
  const canFix = createAuditFixTargetChecker({ projectDir, sourceRoots });
  const { packageNames, findings: manifestFindings } =
    readStorybook11Package(projectDir);
  const testFiles = collectRootedProjectFiles(
    projectDir,
    TEST_CODE_GLOB,
    sourceRoots,
    DEFAULT_IGNORES.filter((pattern) => pattern !== TEST_CODE_GLOB),
  );
  const files = new Map([
    ...codeFiles.concat(testFiles).map((filePath) => [filePath, 'code']),
    ...storyFiles.map((filePath) => [filePath, 'story']),
    ...Object.entries(STORYBOOK_OVERRIDE_PATHS).map(([kind, file]) => [
      resolve(projectDir, file),
      kind,
    ]),
  ]);

  const sourceFindings = [...files].flatMap(([filePath, kind]) => {
    const source = cachedReadFile(filePath);
    if (!source) return [];

    const parsed = parseStoryModule(source, filePath, {
      tokens: kind !== 'code',
    })?.ast;
    const flowAst =
      kind === 'story' &&
      ['.js', '.jsx'].includes(extname(filePath).toLowerCase()) &&
      (!parsed || parsed.errors.length)
        ? parseStoryModule(source, filePath, { flow: true })?.ast
        : undefined;
    const ast = flowAst || parsed;
    if (!ast) return [];

    const parameters =
      kind === 'code'
        ? []
        : auditStorybook11Parameters({
            ast,
            source,
            filePath,
            kind,
            canFix: () =>
              parsed === ast && !ast.errors.length && canFix(filePath),
          });
    const usage = auditStorybook11Usage({
      ast,
      filePath,
      kind,
      packageNames,
      flowAst,
    });
    return parameters
      .concat(usage)
      .sort((left, right) => left.line - right.line)
      .map((finding) => ({ ...finding, filePath }));
  });

  return manifestFindings
    .concat(sourceFindings)
    .map((finding) => makeFinding({ ...finding, docs: finding.docs || docs }));
}
