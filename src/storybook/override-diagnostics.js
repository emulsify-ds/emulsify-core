/**
 * @file Runtime diagnostics for project Storybook override files.
 */

import { coreDocsUrl } from '../docs-url.js';

export const storybookOverrideDirectory = 'config/emulsify-core/storybook';

const docsUrl = coreDocsUrl('extension-points.md');
const reportedWarnings = new Set();

/**
 * Report a Storybook override diagnostic once in the current runtime.
 * @param {string} message - Diagnostic without the documentation link.
 * @returns {void}
 */
export function warnIgnoredStorybookOverride(message) {
  if (reportedWarnings.has(message)) return;
  reportedWarnings.add(message);
  console.warn(`[Emulsify] ${message} See ${docsUrl}`);
}

/**
 * Warn about alternative script filenames without loading them.
 * @param {string} expectedFile - Supported .js filename.
 * @param {string[]} [ignoredFiles=[]] - Detected alternative filenames.
 * @returns {void}
 */
export function warnUnsupportedStorybookOverrideExtensions(
  expectedFile,
  ignoredFiles = [],
) {
  if (!ignoredFiles.length) return;
  const paths = ignoredFiles
    .map((fileName) => `\`${storybookOverrideDirectory}/${fileName}\``)
    .join(', ');
  warnIgnoredStorybookOverride(
    `Ignored Storybook override files ${paths}. Use \`${expectedFile}\` for this override.`,
  );
}
