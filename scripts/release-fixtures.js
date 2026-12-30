/**
 * @file Release-readiness fixture builds for Emulsify Core.
 */

import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { globSync } from 'glob';
import { safeExists } from '../config/vite/utils/fs-safe.js';
import { createUsage, parseArgs as parseCliArgs } from './lib/cli.js';
import { directorySize } from './lib/fs.js';
import { parseNpmPackOutput, run, runNpm } from './lib/proc.js';
import {
  recordFixtureOutcome,
  recordFixturePlan,
} from './lib/release-evidence.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixturesRoot = join(repoRoot, '.github/fixtures/release');
const viteBin = join(repoRoot, 'node_modules/vite/bin/vite.js');
const require = createRequire(import.meta.url);
const storybookManifest = require.resolve('storybook/package.json');
const storybookBin = resolve(
  dirname(storybookManifest),
  JSON.parse(readFileSync(storybookManifest, 'utf8')).bin,
);
const viteConfig = join(repoRoot, 'config/vite/vite.config.js');
const storybookConfigDir = join(repoRoot, '.storybook');
const customElementBrowserTest = join(
  repoRoot,
  'scripts/test-custom-element-storybook.js',
);
const largeTwigComponentCount = 80;
// Storybook 10.5 changes its own manager/runtime chunks under Vite 8, so keep
// the regression gate focused on fixture-owned output. The exclusive ceiling
// preserves the original 484-byte budget over the current 181,845-byte result.
const largeTwigStorybookFixtureJsLimit = 182_329;
const largeTwigStorybookFixtureJsPatterns = [
  'storybook-assets/_content-*.js',
  'storybook-assets/gallery-*.js',
  'storybook-assets/gallery.stories-*.js',
  'storybook-assets/item-*.js',
];

// The lint rule bans double-quoted strings, and these patterns need a literal
// single quote to match single-quoted CSS.
const QUOTE = String.fromCharCode(39);

/**
 * Reject every CSS asset URL form that is wrong for a given stylesheet.
 *
 * The Drupal SDC and no-platform alias fixtures author canonical,
 * namespaced-alias, bare, and deliberately wrong-depth relative URLs. The
 * build must converge all four on the depth that stylesheet actually needs.
 * The URL-prefix rejects are
 * anchored on `url(` and repeated per quote style, so a correct deeper path can
 * never satisfy them and minifier quoting cannot make them vacuous. The
 * optional `dist/assets/` sentinel is for lean-output fixtures, where any
 * reference into the deliberately removed output asset tree is dead. Default
 * self-contained fixtures intentionally reference that directory.
 *
 * @param {string} pattern - Emitted stylesheet to check.
 * @param {{rejectOutputPath?: boolean}} [options] - Whether output asset URLs are invalid.
 * @returns {{pattern: string, strings: string[]}} Reject rule.
 */
const rejectWrongAssetUrls = (pattern, { rejectOutputPath = false } = {}) => ({
  pattern,
  strings: [
    'url(../assets/',
    'url("../assets/',
    `url(${QUOTE}../assets/`,
    'url(/assets/',
    'url("/assets/',
    `url(${QUOTE}/assets/`,
    'url(assets/',
    'url("assets/',
    `url(${QUOTE}assets/`,
    'url(@assets/',
    'url("@assets/',
    `url(${QUOTE}@assets/`,
    '@assets/',
    ...(rejectOutputPath ? ['dist/assets/'] : []),
  ],
});

// The complete file set rules out source directory segments, duplicated
// Storybook output and copied documentation, including MDX in ordinary roots.
const storybookOnlyRootOutput = [
  'dist/css/badge/badge.css',
  'dist/components/badge/badge.twig',
  'dist/foundation/type/type.css',
  'dist/foundation/type/type.js',
  'dist/foundation/type/type.twig',
  'dist/foundation/type/_label.twig',
  'dist/foundation/type/scale.json',
  'dist/storybook/previews/page/sb-page.css',
  'dist/storybook/previews/page/page.js',
];

const releaseFixtures = [
  {
    name: 'drupal-sdc-src-components',
    type: 'vite',
    setup: setupStaleProductionSourceMapFixture,
    assert: [
      'components/card/card.js',
      'components/card/card.css',
      'components/card/card.twig',
      'components/card/card.component.yml',
      'components/card/card.asset.txt',
      'dist/assets/images/canonical.svg',
      'dist/assets/images/bare.svg',
      'dist/assets/images/relative.svg',
    ],
    reject: [
      'components/card/carddoc.js',
      'components/card/carddocs.js',
      'components/card/card.css.map',
      'components/card/card.js.map',
      'dist/components/card/card.js',
      'dist/components/card/card.css',
      'dist/components/card/card.twig',
      'dist/components/card/card.component.yml',
      'dist/components/card/card.asset.txt',
    ],
    assertContent: [
      {
        // Mirrored CSS sits outside dist/, so its self-contained asset target
        // includes the output directory segment as well as the asset path.
        pattern: 'components/card/card.css',
        strings: [
          '../../dist/assets/images/canonical.svg',
          '../../dist/assets/images/canonical.svg?alias=variable#icon',
          '../../dist/assets/images/canonical.svg?alias=literal#icon',
          '../../dist/assets/images/canonical.svg?v=2',
          '../../dist/assets/images/canonical.svg#icon',
          '.card__spaced',
          '../../dist/assets/images/bare.svg',
          '../../dist/assets/images/relative.svg',
        ],
      },
    ],
    rejectContent: [
      rejectWrongAssetUrls('components/card/card.css'),
      {
        pattern: 'components/card/card.css',
        strings: ['../../assets/images/', 'sourceMappingURL='],
      },
    ],
  },
  {
    name: 'drupal-sdc-structure-implementations',
    type: 'vite',
    setup: setupStaleProductionSourceMapFixture,
    verify: assertSdcStructureChunks,
    assert: [
      'components/card/card.js',
      'components/card/card.css',
      'components/card/card.twig',
      'components/card/_content.twig',
      'components/card/card.component.yml',
      'components/card/card.asset.txt',
      'dist/base/theme/theme.js',
      'dist/base/theme/theme.css',
      'dist/layout/grid/grid.css',
      'dist/layout/grid/grid.twig',
      'dist/storybook/layout/grid/sb-grid.css',
      'dist/assets/images/canonical.svg',
      'dist/assets/images/bare.svg',
      'dist/assets/images/relative.svg',
    ],
    reject: [
      'components/card/carddoc.js',
      'components/card/carddocs.js',
      'components/card/card.css.map',
      'components/card/card.js.map',
      'components/theme',
      'components/grid',
      'components/catalog.json',
      'dist/components',
      'base',
      'layout',
      'dist/components/card/card.js',
      'dist/components/card/card.css',
      'dist/components/card/card.twig',
      'dist/components/card/_content.twig',
      'dist/components/card/card.component.yml',
      'dist/components/card/card.asset.txt',
      'dist/js/card/card.js',
      'dist/css/card/card.css',
    ],
    assertContent: [
      {
        pattern: 'components/card/card.css',
        strings: [
          '../../dist/assets/images/canonical.svg',
          '../../dist/assets/images/canonical.svg?alias=variable#icon',
          '../../dist/assets/images/canonical.svg?alias=literal#icon',
          '../../dist/assets/images/canonical.svg?v=2',
          '../../dist/assets/images/canonical.svg#icon',
          '.card__spaced',
          '../../dist/assets/images/bare.svg',
          '../../dist/assets/images/relative.svg',
        ],
      },
      {
        pattern: 'components/card/card.js',
        strings: ['../../dist/assets/images/canonical.svg'],
      },
      {
        pattern: 'dist/base/theme/theme.css',
        strings: [
          '../../assets/images/canonical.svg?alias=variable#icon',
          '../../assets/images/canonical.svg?alias=literal#icon',
        ],
      },
    ],
    rejectContent: [
      rejectWrongAssetUrls('components/card/card.css'),
      rejectWrongAssetUrls('dist/base/theme/theme.css'),
      {
        pattern: 'components/card/card.js',
        strings: ['sourceMappingURL='],
      },
      {
        pattern: 'dist/base/theme/theme.css',
        strings: ['../../../assets/images/'],
      },
      {
        pattern: 'components/card/card.css',
        strings: ['../../assets/images/', 'sourceMappingURL='],
      },
    ],
  },
  {
    name: 'no-platform-src-components',
    type: 'vite',
    assert: [
      'dist/components/card/js/card.js',
      'dist/components/card/js/ReactCard.js',
      'dist/components/card/js/mount.js',
      'dist/components/card/css/card.css',
      'dist/components/card/card.twig',
      'dist/components/card/card.asset.txt',
      'dist/base/base.js',
      'dist/base/base.css',
      'dist/extension-marker.txt',
      'dist/assets/images/canonical.svg',
      'dist/assets/images/bare.svg',
      'dist/assets/images/logo$2x.svg',
      'dist/assets/images/relative.svg',
    ],
    reject: [
      'components/card/card.js',
      'dist/components/card/css/card.css.map',
      'dist/components/card/js/card.js.map',
      'dist/components/card/ReactCard.jsx',
      'dist/components/card/mount.jsx',
      'dist/components/card/js/card2.js',
    ],
    assertContent: [
      {
        pattern: 'dist/base/base.css',
        strings: ['.sass-glob-fixture', '.legacy-sass-glob-fixture'],
      },
      {
        pattern: 'dist/components/card/js/card.js',
        strings: ['consumer-js-alias-still-resolves'],
      },
      {
        // Bucketed component CSS reaches the copy at the root of dist/.
        pattern: 'dist/components/card/css/card.css',
        strings: [
          '../../../assets/images/canonical.svg',
          '../../../assets/images/canonical.svg?alias=variable#icon',
          '../../../assets/images/canonical.svg?alias=literal#icon',
          '../../../assets/images/bare.svg',
          '../../../assets/images/logo$2x.svg',
          '../../../assets/images/relative.svg',
        ],
      },
    ],
    rejectContent: [
      {
        pattern: 'dist/**/*.js',
        strings: ['window.Drupal', 'Drupal.behaviors', 'attachBehaviors'],
      },
      rejectWrongAssetUrls('dist/components/card/css/card.css'),
      {
        pattern: 'dist/components/card/css/card.css',
        strings: ['../../../../assets/images/'],
      },
      {
        pattern: 'dist/**/*.css',
        strings: ['Consumer alias shadow that Core must not resolve'],
      },
    ],
  },
  {
    name: 'drupal-sdc-non-self-contained-output',
    type: 'vite',
    assert: ['components/card/card.css'],
    reject: ['dist/assets/images/canonical.svg'],
    assertContent: [
      {
        pattern: 'components/card/card.css',
        strings: [
          '../../assets/images/canonical.svg',
          '../../assets/images/canonical.svg?v=2',
          '../../assets/images/canonical.svg#icon',
          '.card__spaced',
        ],
      },
    ],
    rejectContent: [
      rejectWrongAssetUrls('components/card/card.css', {
        rejectOutputPath: true,
      }),
    ],
  },
  {
    name: 'non-self-contained-src-assets',
    type: 'vite',
    assert: ['dist/components/card/css/card.css'],
    reject: ['dist/src/assets/images/hero.svg', 'dist/assets/images/hero.svg'],
    assertContent: [
      {
        pattern: 'dist/components/card/css/card.css',
        strings: ['../../../../src/assets/images/hero.svg'],
      },
    ],
    rejectContent: [
      {
        pattern: 'dist/components/card/css/card.css',
        strings: ['url(/src/assets/images/hero.svg)'],
      },
    ],
  },
  {
    name: 'non-self-contained-custom-asset-root',
    type: 'vite',
    assert: ['dist/components/card/css/card.css'],
    reject: ['dist/design-system/assets/images/hero.svg'],
    assertContent: [
      {
        pattern: 'dist/components/card/css/card.css',
        strings: ['../../../../design-system/assets/images/hero.svg'],
      },
    ],
    rejectContent: [
      {
        pattern: 'dist/components/card/css/card.css',
        strings: [
          'url(/assets/images/hero.svg)',
          'url(/design-system/assets/images/hero.svg)',
        ],
      },
    ],
  },
  {
    name: 'asset-rebase-disabled',
    type: 'vite',
    assert: [
      'dist/assets/images/canonical.svg',
      'dist/components/card/css/card.css',
    ],
    assertContent: [
      {
        pattern: 'dist/components/card/css/card.css',
        strings: [
          'url(/assets/images/canonical.svg)',
          'url(../assets/images/canonical.svg)',
        ],
      },
    ],
  },
  {
    name: 'wordpress-src-components',
    type: 'vite',
    assert: [
      'dist/components/card/js/card.js',
      'dist/components/card/js/ReactCard.js',
      'dist/components/card/js/mount.js',
      'dist/components/card/css/card.css',
      'dist/components/card/card.twig',
      'dist/components/card/card.asset.txt',
      'dist/global/base/base.js',
      'dist/global/base/base.css',
      'dist/global/editor/editor.css',
      'dist/global/editor/editor.js',
      'dist/global/foundation/foundation.css',
      'dist/global/foundation/foundation.twig',
      'dist/global/foundation/mark.svg',
      'dist/storybook/base/sb-base.css',
      'dist/extension-marker.txt',
      'dist/assets/images/canonical.svg',
      'dist/assets/images/bare.svg',
      'dist/assets/images/relative.svg',
    ],
    reject: [
      'dist/base/',
      'dist/foundation/',
      'dist/global/global/',
      'dist/global/base/sb-base.css',
      'dist/storybook/global/',
      'components/card/card.js',
      'components/card/ReactCard.js',
      'components/card/mount.js',
      'components/card/card.css',
      'components/card/card.twig',
      'components/card/card.asset.txt',
      'dist/components/card/ReactCard.jsx',
      'dist/components/card/mount.jsx',
    ],
    assertContent: [
      {
        pattern: 'dist/global/foundation/foundation.css',
        strings: ['global/foundation/mark.svg'],
      },
      {
        pattern: 'dist/components/card/css/card.css',
        strings: [
          '../../../assets/images/canonical.svg',
          '../../../assets/images/bare.svg',
          '../../../assets/images/relative.svg',
        ],
      },
    ],
    rejectContent: [
      {
        pattern: 'dist/**/*.js',
        strings: ['window.Drupal', 'Drupal.behaviors', 'attachBehaviors'],
      },
      rejectWrongAssetUrls('dist/components/card/css/card.css'),
      {
        pattern: 'dist/components/card/css/card.css',
        strings: ['../../../../assets/images/'],
      },
    ],
  },
  {
    name: 'legacy-components',
    type: 'vite',
    assert: [
      'dist/components/banner/js/banner.js',
      'dist/components/banner/css/banner.css',
      'dist/components/banner/banner.twig',
      'dist/components/banner/banner.asset.txt',
      'dist/assets/images/canonical.svg',
      'dist/assets/images/bare.svg',
      'dist/assets/images/relative.svg',
    ],
    reject: ['components/banner/js/banner.js'],
    assertContent: [
      {
        pattern: 'dist/components/banner/css/banner.css',
        strings: [
          '../../../assets/images/canonical.svg',
          '../../../assets/images/bare.svg',
          '../../../assets/images/relative.svg',
        ],
      },
    ],
    rejectContent: [
      rejectWrongAssetUrls('dist/components/banner/css/banner.css'),
      {
        pattern: 'dist/components/banner/css/banner.css',
        strings: ['../../../../assets/images/'],
      },
    ],
  },
  {
    name: 'structure-implementations',
    type: 'vite',
    assert: [
      'dist/js/button/button.js',
      'dist/css/button/button.css',
      'dist/components/button/button.twig',
      'dist/components/button/button.asset.txt',
      'dist/foundation/colors/colors.js',
      'dist/foundation/colors/colors.css',
      'dist/foundation/colors/palette.json',
      'dist/layout/grid/grid.twig',
      'dist/storybook/layout/grid/sb-grid.css',
      'dist/tokens/spacing/spacing.json',
      'dist/assets/images/canonical.svg',
      'dist/assets/images/bare.svg',
      'dist/assets/images/relative.svg',
    ],
    reject: ['components/button/button.js'],
    assertContent: [
      {
        // The named root and its colors directory sit two levels below dist/.
        pattern: 'dist/foundation/colors/colors.css',
        strings: [
          '../../assets/images/canonical.svg',
          '../../assets/images/bare.svg',
          '../../assets/images/relative.svg',
        ],
      },
    ],
    rejectContent: [
      rejectWrongAssetUrls('dist/foundation/colors/colors.css'),
      {
        pattern: 'dist/foundation/colors/colors.css',
        strings: ['../../../assets/images/'],
      },
    ],
  },
  {
    name: 'storybook-only-root',
    type: 'vite',
    assert: storybookOnlyRootOutput,
    assertContent: [
      {
        pattern: 'dist/storybook/previews/page/sb-page.css',
        strings: ['.sb-page'],
      },
      {
        pattern: 'dist/storybook/previews/page/page.js',
        strings: ['preview-page'],
      },
    ],
    verify(projectDir) {
      const extra = globSync('dist/**/*', {
        cwd: projectDir,
        nodir: true,
        dot: true,
        ignore: storybookOnlyRootOutput,
      });
      if (extra.length) {
        throw new Error(`Unexpected fixture output: ${extra.join(', ')}`);
      }
    },
  },
  {
    name: 'mixed-storybook',
    type: 'storybook',
    installedConfig: true,
    assert: ['.out/iframe.html'],
    match: [
      '.out/storybook-assets/card.stories-*.js',
      '.out/storybook-assets/greeting-card.stories-*.js',
    ],
    assertContent: [
      {
        pattern: '.out/storybook-assets/card.stories-*.js',
        strings: ['Twig fixture', 'React fixture'],
      },
      {
        pattern: '.out/storybook-assets/greeting-card.stories-*.js',
        strings: [
          'Custom element fixture',
          'Default slot content',
          'greeting-select',
        ],
      },
      {
        pattern: '.out/storybook-assets/*.js',
        strings: ['data-nested-project-alias'],
      },
    ],
    browserTest: customElementBrowserTest,
  },
  {
    name: 'large-twig-storybook',
    type: 'storybook',
    setup: setupLargeTwigStorybookFixture,
    assert: ['.out/iframe.html'],
    match: ['.out/storybook-assets/gallery.stories-*.js'],
    measure: true,
    metricComponentCount: largeTwigComponentCount,
    javascriptMeasurePatterns: largeTwigStorybookFixtureJsPatterns,
    maxMeasuredJavaScriptBytes: largeTwigStorybookFixtureJsLimit,
  },
];

function usage() {
  return createUsage(
    'Usage: node scripts/release-fixtures.js [--fixture <name>] [--list]',
    [
      '  --fixture <name>  Run one fixture by name. Can be repeated or comma-separated.',
      '  --list            Print fixture names and exit.',
      '  --help            Print this help text.',
    ],
  );
}

function parseFixtureNames(value) {
  return String(value || '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
}

function parseArgs(argv) {
  return parseCliArgs(argv, {
    defaults: {
      fixtureNames: [],
      help: false,
      list: false,
    },
    flags: {
      '--list': 'list',
    },
    options: {
      '--fixture': {
        key: 'fixtureNames',
        append: true,
        parse: parseFixtureNames,
        missingMessage: '--fixture requires a fixture name.',
      },
    },
  });
}

function selectedFixtures(fixtureNames) {
  if (!fixtureNames.length) {
    return releaseFixtures;
  }

  const fixturesByName = new Map(
    releaseFixtures.map((fixture) => [fixture.name, fixture]),
  );
  const selected = [];

  for (const fixtureName of fixtureNames) {
    const fixture = fixturesByName.get(fixtureName);
    if (!fixture) {
      const available = releaseFixtures.map(({ name }) => name).join(', ');
      throw new Error(
        `Unknown fixture "${fixtureName}". Available: ${available}`,
      );
    }
    selected.push(fixture);
  }

  return selected;
}

function copyFixture(fixture) {
  const { name, setup } = fixture;
  const source = join(fixturesRoot, name);
  const target = mkdtempSync(join(tmpdir(), `emulsify-core-${name}-`));
  cpSync(source, target, { recursive: true });
  if (typeof setup === 'function') {
    setup(target);
  }
  linkFixturePackages(target, fixture);
  return target;
}

function setupStaleProductionSourceMapFixture(projectDir) {
  const componentDir = join(projectDir, 'components/card');
  mkdirSync(componentDir, { recursive: true });
  writeFileSync(join(componentDir, 'card.js.map'), '{"version":3}\n');
  writeFileSync(join(componentDir, 'card.css.map'), '{"version":3}\n');
}

function setupLargeTwigStorybookFixture(projectDir) {
  const componentsDir = join(projectDir, 'src/components');

  for (let index = 1; index <= largeTwigComponentCount; index += 1) {
    const id = String(index).padStart(3, '0');
    const componentName = `item-${id}`;
    const componentDir = join(componentsDir, componentName);
    mkdirSync(componentDir, { recursive: true });
    writeFileSync(
      join(componentDir, `${componentName}.twig`),
      [
        '<article class="large-item large-item--{{ variant|default(\'standard\') }}">',
        `  {{ include('@components/${componentName}/_content.twig', {`,
        `    label: label|default('Item ${id}'),`,
        `    index: ${index}`,
        '  }) }}',
        '</article>',
        '',
      ].join('\n'),
    );
    writeFileSync(
      join(componentDir, '_content.twig'),
      [
        `<span data-large-item="${id}">`,
        '  {{ label }} #{{ index }}',
        '</span>',
        '',
      ].join('\n'),
    );
  }
}

/**
 * Materialize Core at the installed config path so preview.js sees a fixture override.
 * @param {string} coreDir - Directory for the package's published files.
 */
function copyPublishedCore(coreDir) {
  const output = runNpm(['pack', '--dry-run', '--ignore-scripts', '--json'], {
    cwd: repoRoot,
    mode: 'exec',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const { files } = parseNpmPackOutput(output);
  for (const { path } of files) {
    const target = join(coreDir, path);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(repoRoot, path), target);
  }
  linkPackage(join(repoRoot, 'node_modules'), join(coreDir, 'node_modules'));
}

function linkFixturePackages(projectDir, fixture) {
  const nodeModulesDir = join(projectDir, 'node_modules');
  const scopeDir = join(nodeModulesDir, '@emulsify');
  mkdirSync(scopeDir, { recursive: true });
  const coreDir = join(scopeDir, 'core');
  if (fixture.installedConfig) {
    copyPublishedCore(coreDir);
  } else {
    linkPackage(repoRoot, coreDir);
  }

  for (const dependency of [
    '@storybook',
    '@vitejs',
    'react',
    'react-dom',
    'storybook',
    'twig',
    'vite',
  ]) {
    linkPackage(
      join(repoRoot, 'node_modules', dependency),
      join(nodeModulesDir, dependency),
    );
  }
}

function linkPackage(source, target) {
  try {
    symlinkSync(source, target, 'junction');
  } catch (error) {
    if (error.code !== 'EEXIST') {
      throw error;
    }
  }
}

function fixtureRunOptions(cwd) {
  return {
    cwd,
    env: {
      ...process.env,
      CI: '1',
      FORCE_COLOR: '0',
      NODE_OPTIONS: '--no-deprecation',
    },
    echoOutputOnFailure: true,
    failureMessage: ({ args, command, status }) =>
      `${command} ${args.join(' ')} failed in ${cwd} with exit ${status}`,
  };
}

function assertExists(projectDir, relPaths) {
  for (const relPath of relPaths) {
    const absPath = join(projectDir, relPath);
    if (!safeExists(absPath)) {
      throw new Error(`Expected fixture output missing: ${relPath}`);
    }
  }
}

function assertMissing(projectDir, relPaths = []) {
  for (const relPath of relPaths) {
    const absPath = join(projectDir, relPath);
    if (safeExists(absPath)) {
      throw new Error(`Unexpected fixture output exists: ${relPath}`);
    }
  }
}

function assertMatches(projectDir, patterns = []) {
  for (const pattern of patterns) {
    const matches = globSync(pattern, {
      cwd: projectDir,
      nodir: true,
    });
    if (!matches.length) {
      throw new Error(`Expected fixture output pattern missing: ${pattern}`);
    }
  }
}

function readPatternContents(projectDir, pattern) {
  const matches = globSync(pattern, {
    cwd: projectDir,
    nodir: true,
  });

  if (!matches.length) {
    throw new Error(`Expected fixture output pattern missing: ${pattern}`);
  }

  return matches
    .map((match) => readFileSync(join(projectDir, match), 'utf8'))
    .join('\n');
}

function assertContent(projectDir, assertions = []) {
  for (const { pattern, strings = [] } of assertions) {
    const contents = readPatternContents(projectDir, pattern);

    for (const expectedString of strings) {
      if (!contents.includes(expectedString)) {
        throw new Error(
          `Expected fixture output pattern ${pattern} to contain "${expectedString}".`,
        );
      }
    }
  }
}

function assertNoContent(projectDir, assertions = []) {
  for (const { pattern, strings = [] } of assertions) {
    const contents = readPatternContents(projectDir, pattern);

    for (const rejectedString of strings) {
      if (contents.includes(rejectedString)) {
        throw new Error(
          `Unexpected fixture output pattern ${pattern} contains "${rejectedString}".`,
        );
      }
    }
  }
}

function assertSdcStructureChunks(projectDir) {
  const chunks = [
    {
      name: 'card-shared',
      marker: 'Drupal SDC shared chunk',
      entries: ['components/card/card.js', 'dist/base/theme/theme.js'],
    },
    {
      name: 'card-lazy',
      marker: 'Drupal SDC lazy chunk',
      entries: ['components/card/card.js'],
    },
  ];

  for (const { name, marker, entries } of chunks) {
    const chunkPattern = `dist/assets/${name}-*.js`;
    const [chunkPath] = globSync(chunkPattern, {
      cwd: projectDir,
      nodir: true,
    });
    if (!chunkPath) {
      throw new Error(
        `Expected fixture output pattern missing: ${chunkPattern}`,
      );
    }
    assertContent(projectDir, [
      { pattern: chunkPath, strings: [marker] },
      ...entries.map((pattern) => ({
        pattern,
        strings: [relative(dirname(pattern), chunkPath).split(sep).join('/')],
      })),
    ]);
  }
}

function formatBytes(bytes) {
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function javascriptOutputSize(outputDir, patterns = ['**/*.js']) {
  const filePaths = new Set(
    patterns.flatMap((pattern) =>
      globSync(pattern, {
        cwd: outputDir,
        nodir: true,
      }),
    ),
  );

  return Array.from(filePaths).reduce((totalBytes, filePath) => {
    return totalBytes + statSync(join(outputDir, filePath)).size;
  }, 0);
}

function runViteFixture(fixture) {
  const projectDir = copyFixture(fixture);
  try {
    console.log(`→ Running Vite fixture: ${fixture.name}`);
    run(
      process.execPath,
      [viteBin, 'build', '--config', viteConfig],
      fixtureRunOptions(projectDir),
    );
    assertExists(projectDir, fixture.assert);
    assertMissing(projectDir, fixture.reject);
    assertContent(projectDir, fixture.assertContent);
    assertNoContent(projectDir, fixture.rejectContent);
    fixture.verify?.(projectDir);
    console.log(`✓ Vite fixture passed: ${fixture.name}`);
  } finally {
    rmSync(projectDir, { recursive: true, force: true });
  }
}

function runStorybookFixture(fixture) {
  const projectDir = copyFixture(fixture);
  const outputDir = join(projectDir, '.out');
  const configDir = fixture.installedConfig
    ? join(projectDir, 'node_modules/@emulsify/core/.storybook')
    : storybookConfigDir;
  try {
    console.log(`→ Running Storybook fixture: ${fixture.name}`);
    const startedAt = process.hrtime.bigint();
    run(
      process.execPath,
      [storybookBin, 'build', '--config-dir', configDir, '-o', outputDir],
      fixtureRunOptions(projectDir),
    );
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    assertExists(projectDir, fixture.assert);
    assertMatches(projectDir, fixture.match);
    assertContent(projectDir, fixture.assertContent);
    assertNoContent(projectDir, fixture.rejectContent);
    if (fixture.browserTest) {
      console.log(`  → Running browser assertions: ${fixture.name}`);
      run(
        process.execPath,
        [fixture.browserTest, outputDir],
        fixtureRunOptions(projectDir),
      );
      console.log(`  ✓ Browser assertions passed: ${fixture.name}`);
    }
    if (fixture.measure) {
      const outputSize = directorySize(outputDir);
      const jsBytes = javascriptOutputSize(outputDir);
      const measuredJsBytes = javascriptOutputSize(
        outputDir,
        fixture.javascriptMeasurePatterns,
      );
      if (
        Number.isFinite(fixture.maxMeasuredJavaScriptBytes) &&
        measuredJsBytes >= fixture.maxMeasuredJavaScriptBytes
      ) {
        throw new Error(
          `${fixture.name} emitted ${measuredJsBytes} measured JS bytes; expected less than ${fixture.maxMeasuredJavaScriptBytes}.`,
        );
      }
      console.log(
        `  Storybook metrics (${fixture.name}): ${(durationMs / 1000).toFixed(
          2,
        )}s, ${formatBytes(outputSize)} output, ${formatBytes(
          jsBytes,
        )} JS, ${formatBytes(measuredJsBytes)} measured JS${
          fixture.metricComponentCount
            ? `, ${fixture.metricComponentCount} generated Twig components`
            : ''
        }`,
      );
    }
    console.log(`✓ Storybook fixture passed: ${fixture.name}`);
  } finally {
    rmSync(projectDir, { recursive: true, force: true });
  }
}

function runFixture(fixture) {
  if (fixture.type === 'vite') {
    runViteFixture(fixture);
    return;
  }
  if (fixture.type === 'storybook') {
    runStorybookFixture(fixture);
    return;
  }

  throw new Error(
    `Unsupported fixture type "${fixture.type}" for ${fixture.name}.`,
  );
}

try {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    console.log(usage());
    process.exit(0);
  }
  if (options.list) {
    console.log(releaseFixtures.map(({ name }) => name).join('\n'));
    process.exit(0);
  }

  const fixturesToRun = selectedFixtures(options.fixtureNames);
  recordFixturePlan(
    'release',
    fixturesToRun.map(({ name }) => name),
  );
  const label =
    fixturesToRun.length === releaseFixtures.length
      ? 'full release fixture suite'
      : fixturesToRun.map(({ name }) => name).join(', ');

  console.log(`Running ${fixturesToRun.length} fixture(s): ${label}`);
  for (const fixture of fixturesToRun) {
    const startedAt = performance.now();
    recordFixtureOutcome('release', fixture.name, 'running', 0);
    try {
      runFixture(fixture);
      recordFixtureOutcome(
        'release',
        fixture.name,
        'passed',
        performance.now() - startedAt,
      );
    } catch (error) {
      recordFixtureOutcome(
        'release',
        fixture.name,
        'failed',
        performance.now() - startedAt,
      );
      throw error;
    }
  }
} catch (error) {
  console.error(error.message || error);
  console.error('');
  console.error(usage());
  process.exit(1);
}
