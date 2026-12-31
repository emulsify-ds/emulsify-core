/**
 * @file Tests for generated-theme consumer dependency contracts.
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  assertContractDependencies,
  assertFixtureCoverage,
  assertProvidedBinaries,
  contractScriptNames,
} from '../scripts/lib/consumer-contract.js';

const readJson = (relativePath) =>
  JSON.parse(readFileSync(resolve(process.cwd(), relativePath), 'utf8'));

const hasOnlyScriptNames = (scripts) =>
  Array.isArray(scripts) &&
  scripts.length > 0 &&
  scripts.every((script) => typeof script === 'string' && script);

describe('consumer dependency contract', () => {
  const contract = readJson('config/consumer-contract.json');
  const packageJson = readJson('package.json');
  const fixturePackages = new Map(
    Object.entries(contract.fixtures || {}).map(([fixtureName, fixture]) => [
      fixtureName,
      readJson(`${fixture.directory}/package.json`),
    ]),
  );

  it('resolves a single copy of Twig 3 for the compiler and Drupal filters', () => {
    const { packages } = readJson('package-lock.json');
    const copies = Object.keys(packages).filter((path) =>
      path.endsWith('node_modules/twig'),
    );
    expect(copies).toEqual(['node_modules/twig']);
    expect(packages['node_modules/twig'].version).toMatch(/^3\./);
  });

  it('pins the Storybook toolchain and the Docs fixture to the same patch', () => {
    const { storybook } = packageJson.dependencies;
    expect(storybook).toMatch(/^\d+\.\d+\.\d+$/);
    for (const name of [
      '@storybook/addon-a11y',
      '@storybook/addon-links',
      '@storybook/addon-themes',
      '@storybook/react',
      '@storybook/react-vite',
      'eslint-plugin-storybook',
    ]) {
      expect(packageJson.dependencies[name]).toBe(storybook);
    }
    expect(
      fixturePackages.get('tool-customization').dependencies,
    ).toMatchObject({
      storybook,
      '@storybook/addon-docs': storybook,
    });
  });

  it('keeps every consumer-contract package in dependencies', () => {
    expect(() =>
      assertContractDependencies(contract, packageJson, fixturePackages),
    ).not.toThrow();
  });

  it('keeps provided binaries separate from Whisk script mappings', () => {
    expect(contract.providedBinaries).toEqual({
      emulsify: {
        package: '@emulsify/cli',
        description:
          'Core 4.x compatibility bridge for the project-local Emulsify CLI binary.',
      },
    });
    expect(contract.dependencies['@emulsify/cli']).toBeUndefined();
    expect(() => assertProvidedBinaries(contract, packageJson)).not.toThrow();

    const packageWithoutCli = {
      ...packageJson,
      dependencies: { ...packageJson.dependencies },
    };
    delete packageWithoutCli.dependencies['@emulsify/cli'];

    expect(() => assertProvidedBinaries(contract, packageWithoutCli)).toThrow(
      'emulsify requires package.json#dependencies["@emulsify/cli"]',
    );
  });

  it('records one-line notes for every kept contract package', () => {
    const notes = contract.notes || {};
    const missingNotes = Object.keys(contract.dependencies || {}).filter(
      (dependency) =>
        typeof notes[dependency] !== 'string' ||
        !notes[dependency].trim() ||
        notes[dependency].includes('\n'),
    );

    expect(missingNotes).toEqual([]);
  });

  it('maps every contract package to at least one Whisk script', () => {
    const invalidScripts = Object.entries(contract.dependencies || {})
      .filter(([, scripts]) => !hasOnlyScriptNames(scripts))
      .map(([dependency]) => dependency);

    expect(invalidScripts).toEqual([]);
  });

  it('represents every contract script in a behavioral fixture', () => {
    expect(() =>
      assertFixtureCoverage(contract, fixturePackages),
    ).not.toThrow();
    expect(contractScriptNames(contract)).toEqual([
      'develop',
      'build',
      'vite',
      'storybook',
      'storybook-build',
      'lint-js',
      'lint-styles',
      'test',
      'coverage',
      'twatch',
      'a11y',
    ]);
  });

  it('keeps the full extension examples in sync with the packed consumer', () => {
    const { directory } = contract.fixtures['tool-customization'];
    const read = (file) =>
      readFileSync(resolve(process.cwd(), file), 'utf8').replace(/\r\n/g, '\n');
    const guide = read('docs/extension-points.md');
    // Each complete example is labelled with its project-relative filename.
    const examples = [
      ...guide.matchAll(/\*\*`([^`]+)`\*\*\n\n```\w+\n([\s\S]*?)\n```/g),
    ];
    expect(examples.length).toBeGreaterThan(0);
    expect(examples).toHaveLength(guide.match(/^```\w+/gm).length);
    for (const [, file, example] of examples) {
      expect({ file, example }).toEqual({
        file,
        example: read(`${directory}/${file}`).trimEnd(),
      });
    }
  });

  it('reports the affected scripts and fixtures for a removed dependency', () => {
    const packageWithoutVite = {
      ...packageJson,
      dependencies: { ...packageJson.dependencies },
    };
    delete packageWithoutVite.dependencies.vite;

    expect(() =>
      assertContractDependencies(contract, packageWithoutVite, fixturePackages),
    ).toThrow(
      [
        'Missing consumer-contract dependencies in package.json#dependencies:',
        '- vite (scripts: build, vite, develop; fixtures: whisk-drupal, none, wordpress-twig, tool-customization)',
      ].join('\n'),
    );
  });

  it('fails when a mapped script disappears from all fixture packages', () => {
    const packagesWithoutDevelop = new Map(fixturePackages);
    const whiskPackage = packagesWithoutDevelop.get('whisk-drupal');
    packagesWithoutDevelop.set('whisk-drupal', {
      ...whiskPackage,
      scripts: Object.fromEntries(
        Object.entries(whiskPackage.scripts).filter(
          ([scriptName]) => scriptName !== 'develop',
        ),
      ),
    });

    expect(() =>
      assertFixtureCoverage(contract, packagesWithoutDevelop),
    ).toThrow(
      'Consumer contract scripts are not represented by a fixture package: develop.',
    );
  });

  it('pins both supported React peer majors for the mixed fixture', () => {
    expect(contract.reactMatrix).toEqual({
      fixture: 'mixed-storybook',
      versions: {
        18: '18.3.1',
        19: '19.2.7',
      },
    });
    expect(packageJson.peerDependencies.react).toContain('^18.0.0');
    expect(packageJson.peerDependencies.react).toContain('^19.0.0');
    expect(packageJson.peerDependencies['react-dom']).toContain('^18.0.0');
    expect(packageJson.peerDependencies['react-dom']).toContain('^19.0.0');
  });
});
