/**
 * @file Package attribution and library output rows for the develop reporter.
 */

import {
  buildOutputSummaryRows,
  summarizeBundle,
  summarizePackageFiles,
} from '../reporter/source-roots.js';

function chunk(code, lengths, isEntry = false) {
  return {
    type: 'chunk',
    isEntry,
    code,
    modules: Object.fromEntries(
      Object.entries(lengths).map(([id, renderedLength]) => [
        id,
        { renderedLength },
      ]),
    ),
  };
}

function asset(source, ...originalFileNames) {
  return { type: 'asset', source, originalFileNames };
}

describe('summarizePackageFiles', () => {
  it('attributes package code in a mixed entry without scaling up', () => {
    const bundle = {
      'components/card.js': chunk(
        'x'.repeat(300),
        {
          '/theme/src/card.js': 30,
          '/theme/node_modules/widget/dist/index.js': 160,
        },
        true,
      ),
    };

    expect(summarizePackageFiles(bundle)).toEqual({
      packageCount: 1,
      totalBytes: 160,
      largest: {
        fileName: 'widget/dist/index.js',
        packageName: 'widget',
        bytes: 160,
        outputFileName: 'components/card.js',
      },
      packageOutputs: new Set(),
    });
  });

  it('scales down by the ratio of emitted bytes to all rendered lengths', () => {
    const bundle = {
      'components/card.js': chunk(
        '€'.repeat(20),
        {
          '/theme/src/card.js': 20,
          '/theme/node_modules/widget/index.js': 60,
          '\0virtual:theme': 40,
        },
        true,
      ),
    };

    expect(summarizePackageFiles(bundle)).toMatchObject({
      totalBytes: 30,
      largest: { bytes: 30 },
    });
  });

  it('counts a package-only chunk at full size without inflating a module', () => {
    const vendor = chunk('x'.repeat(80), {
      '/theme/node_modules/widget/index.js': 27,
      '/theme/node_modules/utility/index.js': 7,
      '\0/theme/node_modules/virtual-shim/index.js': 8,
      'virtual:/theme/node_modules/virtual-other/index.js': 3,
    });

    expect(summarizePackageFiles({ 'vendor.js': vendor })).toEqual({
      packageCount: 2,
      totalBytes: 80,
      largest: {
        fileName: 'widget/index.js',
        packageName: 'widget',
        bytes: 27,
        outputFileName: 'vendor.js',
      },
      packageOutputs: new Set(['vendor.js']),
    });
  });

  it('never classifies an entry or a chunk with a relative module as package-only', () => {
    const modules = { '/theme/node_modules/widget/index.js': 20 };

    expect(
      summarizePackageFiles({
        'entry.js': chunk('x'.repeat(30), modules, true),
        'shared.js': chunk('x'.repeat(80), { ...modules, 'src/theme.js': 12 }),
      }),
    ).toMatchObject({
      packageCount: 1,
      totalBytes: 40,
      packageOutputs: new Set(),
    });
  });

  it('attributes package-only assets to their first original file', () => {
    const bundle = {
      'font.woff2': asset(
        new Uint8Array(160),
        '/theme/node_modules/@scope/icons/fonts/font.woff2',
        '/theme/node_modules/another-copy/fonts/font.woff2',
      ),
      'project.png': asset('x'.repeat(300), '/theme/src/project.png'),
      'combined.png': asset(
        'x'.repeat(400),
        '/theme/node_modules/widget/image.png',
        '/theme/src/project.png',
      ),
      'no-origins.png': asset('x'.repeat(500)),
      'vendor.js.map': asset(
        'x'.repeat(600),
        '/theme/node_modules/widget/index.js.map',
      ),
    };

    expect(summarizePackageFiles(bundle)).toEqual({
      packageCount: 1,
      totalBytes: 160,
      largest: {
        fileName: '@scope/icons/fonts/font.woff2',
        packageName: '@scope/icons',
        bytes: 160,
        outputFileName: 'font.woff2',
      },
      packageOutputs: new Set(['font.woff2']),
    });
  });

  it.each([
    ['/theme', 'node_modules/widget/font.woff2'],
    ['C:/theme/app', '../node_modules/widget/font.woff2'],
  ])(
    'resolves asset originals relative to the Vite root %s',
    (root, original) => {
      const bundle = {
        'font.woff2': asset(new Uint8Array(100), original),
        'entry.js': chunk('x'.repeat(200), {
          'node_modules/widget/relative.js': 200,
        }),
      };

      expect(summarizePackageFiles(bundle, root)).toEqual({
        packageCount: 1,
        totalBytes: 100,
        largest: {
          fileName: 'widget/font.woff2',
          packageName: 'widget',
          bytes: 100,
          outputFileName: 'font.woff2',
        },
        packageOutputs: new Set(['font.woff2']),
      });
    },
  );

  it.each([
    [
      '/theme/node_modules/.pnpm/@scope+one@1.0.0/node_modules/@scope/one/lib.js',
      '@scope/one/lib.js',
      '@scope/one',
    ],
    ['C:\\theme\\node_modules\\one\\lib.js?raw', 'one/lib.js', 'one'],
    [
      '/theme/.yarn/cache/one.zip/node_modules/one/lib.js?import',
      'one/lib.js',
      'one',
    ],
  ])('attributes %s to its owning package', (id, fileName, packageName) => {
    expect(
      summarizePackageFiles({
        'entry.js': chunk('x'.repeat(50), { [id]: 50 }, true),
      }),
    ).toMatchObject({ largest: { fileName, packageName } });
  });

  it('breaks ties by package file path and emits a stable output path', () => {
    const lengths = {
      '/theme/node_modules/zeta/file.js': 30,
      '/theme/node_modules/alpha/file.js': 30,
    };
    const bundle = {
      'z.js': chunk('x'.repeat(60), lengths, true),
      'a.js': chunk('x'.repeat(60), lengths, true),
    };

    expect(summarizePackageFiles(bundle).largest).toMatchObject({
      fileName: 'alpha/file.js',
      outputFileName: 'a.js',
    });
  });

  it('omits the summary when no package files reached the output', () => {
    expect(summarizePackageFiles()).toBeUndefined();
    expect(summarizePackageFiles({})).toBeUndefined();
    expect(
      summarizePackageFiles({
        'project.js': chunk('x'.repeat(100), {
          'node_modules/relative/file.js': 10,
          '/workspace/linked/file.js': 10,
          '/theme/almost_node_modules/file.js': 10,
          '\0/theme/node_modules/virtual/file.js': 10,
        }),
        'font.woff2': asset('font', 'node_modules/relative/font.woff2'),
      }),
    ).toBeUndefined();
  });
});

describe('library output summary', () => {
  const bundle = {
    'global/style.css': asset('x'.repeat(100)),
    'global/font.woff2': asset('x'.repeat(200)),
    'components\\card\\card.js': chunk('x'.repeat(300), {}),
    'components\\vendor.js': chunk('x'.repeat(400), {}),
  };
  const packageOutputs = new Set([
    'global/font.woff2',
    'components\\vendor.js',
  ]);

  it('keeps package-only sizes and counts when computing the write tally', () => {
    const tally = {
      fileCount: 4,
      totalBytes: 1000,
      largest: { fileName: 'components\\card\\card.js', bytes: 300 },
    };

    expect(summarizeBundle(bundle, packageOutputs)).toEqual(tally);
    expect(buildOutputSummaryRows({ bundle, packageOutputs })).toEqual([
      { path: 'dist', write: tally },
    ]);
  });

  it('excludes package-only files from both mirrored largest columns', () => {
    expect(
      buildOutputSummaryRows({
        bundle,
        packageOutputs,
        mirrorComponentOutput: true,
      }),
    ).toEqual([
      {
        path: 'dist',
        write: {
          fileCount: 2,
          totalBytes: 300,
          largest: { fileName: 'global/style.css', bytes: 100 },
        },
      },
      {
        path: 'components/',
        write: {
          fileCount: 2,
          totalBytes: 700,
          largest: { fileName: 'card/card.js', bytes: 300 },
        },
      },
    ]);
  });

  it('omits largest when every output belongs to a package', () => {
    expect(summarizeBundle(bundle, new Set(Object.keys(bundle)))).toEqual({
      fileCount: 4,
      totalBytes: 1000,
      largest: undefined,
    });
  });
});
