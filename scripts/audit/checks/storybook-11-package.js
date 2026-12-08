/**
 * @file Check a project's package manifest for Storybook 11 readiness.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { makeFinding } from '../lib/findings.js';
import {
  moduleBody,
  parseStoryModule,
  staticPropertyName,
} from '../lib/story-ast.js';

const migrationDocs =
  'https://github.com/storybookjs/storybook/blob/v11.0.3/MIGRATION.md';
const dependencySections = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];
const shellQuotes = '"\u0027';
const testRunner = '@storybook/test-runner';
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
 * @returns {string[][]} Words for each command segment.
 */
function commandWords(script) {
  const commands = [[]];
  let quote = '';
  let word = '';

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
    } else if (';&|\n'.includes(character) || !character.trim()) {
      if (word) commands.at(-1).push(word);
      word = '';
      if (';&|\n'.includes(character)) commands.push([]);
    } else {
      word += character;
    }
  }

  if (word) commands.at(-1).push(word);
  return commands;
}

/**
 * Find flags on Storybook dev itself within a package script.
 * @param {string} script - Package script text.
 * @returns {boolean} Whether a Storybook dev command uses --no-open.
 */
function usesNoOpen(script) {
  return commandWords(script).some((words) => {
    const start = words.findIndex(
      (word) => !launchPrefixes.has(word) && !word.includes('='),
    );
    if (start === -1) return false;
    const [bin, subcommand, ...args] = words.slice(start);
    const name = bin.replaceAll('\\', '/').split('/').at(-1);
    const end = args.indexOf('--');
    return (
      subcommand === 'dev' &&
      (name === 'storybook' ||
        name === 'storybook.cmd' ||
        name.startsWith('storybook@')) &&
      args.slice(0, end === -1 ? args.length : end).includes('--no-open')
    );
  });
}

/**
 * Read project dependency declarations and check package scripts.
 * @param {string} projectDir - Project root to scan.
 * @returns {{packageNames?: Set<string>, findings: object[]}} Package names and findings.
 */
export function readStorybook11Package(projectDir) {
  const filePath = resolve(projectDir, 'package.json');
  const findings = [];
  let source;

  try {
    source = readFileSync(filePath, 'utf8');
    JSON.parse(source);
  } catch (error) {
    return error.code === 'ENOENT'
      ? { packageNames: new Set(), findings }
      : { findings };
  }

  const parsed = parseStoryModule(`(${source})`, filePath);
  const manifest = moduleBody(parsed?.ast)[0]?.expression;
  if (manifest?.type !== 'ObjectExpression') return { findings };

  const sections = new Map(
    manifest.properties.map((property) => [
      staticPropertyName(property),
      property.value,
    ]),
  );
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

  for (const script of sections.get('scripts')?.properties || []) {
    if (
      script.value?.type !== 'StringLiteral' ||
      !usesNoOpen(script.value.value)
    )
      continue;
    findings.push(
      makeFinding({
        id: 'storybook-11-no-open',
        filePath,
        line: script.loc.start.line,
        message: `Remove --no-open from the Storybook dev command in scripts.${staticPropertyName(script)}. Browser launch is opt-in in Storybook 11.`,
        docs: `${migrationDocs}#storybook-dev-no-longer-opens-a-browser-by-default`,
      }),
    );
  }

  return { packageNames, findings };
}
