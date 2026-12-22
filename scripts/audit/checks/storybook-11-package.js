/**
 * @file Check a project's package manifest for Storybook 11 readiness.
 */

import { makeFinding } from '../lib/findings.js';
import {
  dependencySections,
  readPackageManifest,
} from '../lib/package-json.js';
import { staticPropertyName } from '../lib/story-ast.js';

const migrationDocs =
  'https://github.com/storybookjs/storybook/blob/v11.0.3/MIGRATION.md';
const shellQuotes = '"\u0027';
export const testRunner = '@storybook/test-runner';
const launchPrefixes = new Set([
  'env',
  'cross-env',
  'npx',
  'npm',
  'pnpm',
  'yarn',
  'bunx',
  'exec',
  'dlx',
  '--',
  '--yes',
  '-y',
  '--no-install',
]);

/**
 * Split simple package scripts into command words, preserving quoted arguments.
 * @param {string} script - Package script text.
 * @returns {{value:string,end:number}[][]} Command words with their original end offsets.
 */
function commandWords(script) {
  const commands = [[]];
  let quote = '';
  let word = '';
  let quoted = false;

  for (let index = 0; index < script.length; index += 1) {
    const character = script[index];
    if (quote) {
      const next = script[index + 1];
      if (
        quote === '"' &&
        character === '\\' &&
        (next === '"' || next === '\\')
      ) {
        word += next;
        index += 1;
      } else if (character === quote) {
        quote = '';
      } else {
        word += character;
      }
    } else if (shellQuotes.includes(character)) {
      quote = character;
      quoted = true;
    } else if (';&|\n'.includes(character) || !character.trim()) {
      if (word || quoted) commands.at(-1).push({ value: word, end: index });
      quoted = false;
      word = '';
      if (';&|\n'.includes(character)) commands.push([]);
    } else {
      word += character;
    }
  }

  if ((word || quoted) && !quote)
    commands.at(-1).push({ value: word, end: script.length });
  return commands;
}

/** Remove only --no-open arguments on Storybook dev, keeping unrelated shell text intact. */
function withoutNoOpen(script) {
  const edits = [];
  for (const words of commandWords(script)) {
    const start = words.findIndex(
      ({ value }) => !launchPrefixes.has(value) && !value.includes('='),
    );
    if (start === -1 || words[start + 1]?.value !== 'dev') continue;
    const name = words[start].value.replaceAll('\\', '/').split('/').at(-1);
    if (
      name !== 'storybook' &&
      name !== 'storybook.cmd' &&
      !name.startsWith('storybook@')
    )
      continue;

    for (
      let i = start + 2;
      i < words.length && words[i].value !== '--';
      i += 1
    ) {
      if (words[i].value === '--no-open') {
        edits.push([words[i - 1].end, words[i].end]);
      }
    }
  }
  return edits.reduceRight(
    (text, [start, end]) => text.slice(0, start) + text.slice(end),
    script,
  );
}

/** Check Storybook dev scripts in both the default and Storybook 11 audits. */
export function auditNoOpenScripts({ sections, filePath, replaceValue }) {
  const findings = [];
  for (const script of sections.get('scripts')?.properties || []) {
    if (script.value?.type !== 'StringLiteral') continue;
    const command = script.value.value;
    const replacement = withoutNoOpen(command);
    if (replacement === command) continue;
    findings.push(
      makeFinding({
        id: 'storybook-11-no-open',
        filePath,
        line: script.loc.start.line,
        message: `Remove --no-open from the Storybook dev command in scripts.${staticPropertyName(script)}. Browser launch is opt-in in Storybook 11.`,
        ...replaceValue(script.value, replacement),
        docs: `${migrationDocs}#storybook-dev-no-longer-opens-a-browser-by-default`,
      }),
    );
  }

  return findings;
}

/**
 * Read project dependency declarations and check package scripts.
 * @param {string} projectDir - Project root to scan.
 * @returns {{packageNames?: Set<string>, findings: object[]}} Package names and findings.
 */
export function readStorybook11Package(projectDir) {
  const manifest = readPackageManifest({ projectDir });
  const findings = [];
  if (!manifest) return { findings };
  const { sections, filePath } = manifest;
  const packageNames = new Set();

  for (const section of dependencySections) {
    for (const dependency of sections.get(section)?.properties || []) {
      const name = staticPropertyName(dependency);
      packageNames.add(name);
      if (name !== testRunner) continue;
      findings.push(
        makeFinding({
          id: 'storybook-11-test-runner',
          filePath,
          line: dependency.loc.start.line,
          message:
            'Storybook 11 drops support for @storybook/test-runner. Migrate Vite-based setups to the Vitest addon.',
          docs: `${migrationDocs}#test-runner-support-removed`,
        }),
      );
    }
  }

  findings.push(...auditNoOpenScripts(manifest));
  return { packageNames, findings };
}
