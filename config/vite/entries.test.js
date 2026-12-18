/**
 * @file Tests for Vite/Rollup entry key generation.
 */

import { mkdtempSync, rmSync } from 'fs';
import { join, relative, sep } from 'path';
import { tmpdir } from 'os';
import { buildInputs } from './entries.js';
import { resolveProjectStructure, relativeFrom } from './project-structure.js';
import { toPosixPath } from './utils/paths.js';

const makeTempProject = () => mkdtempSync(join(tmpdir(), 'emulsify-core-'));

const sourceEntry = (absPath, rootType, roots) => {
  const root =
    roots.find((candidate) => {
      const rel = relative(candidate.directory, absPath);
      return rel && !rel.startsWith('..') && !rel.includes(`..${sep}`);
    }) || roots[0];

  return {
    absPath,
    relPath: root ? relativeFrom(absPath, root.directory) : absPath,
    root,
    rootType,
  };
};

const fakeSourceFileIndex = ({ componentFiles = [], globalFiles = [] }) => ({
  all: () => [...componentFiles, ...globalFiles],
  componentFiles: () => componentFiles,
  globalFiles: () => globalFiles,
});

const jsxExclusionEntryPaths = [
  'src/components/card/Card.jsx',
  'src/components/card/Card.stories.jsx',
  'src/components/card/Card.component.jsx',
  'src/components/card/Card.min.jsx',
  'src/components/card/Card.test.jsx',
];

const jsxDocumentationEntryPaths = [
  'src/components/card/Card.doc.jsx',
  'src/components/card/Card.docs.jsx',
];

const jsDocumentationEntryPaths = [
  'src/components/card/card.doc.js',
  'src/components/card/card.docs.js',
];

const buildContext = (
  projectDir,
  {
    platform = 'none',
    SDC = false,
    srcExists = true,
    structureImplementations = [],
    componentFilePaths = [],
    globalFilePaths = [],
  } = {},
) => {
  const srcDir = srcExists
    ? join(projectDir, 'src')
    : join(projectDir, 'components');
  const absoluteStructureImplementations = structureImplementations.map(
    (implementation) => ({
      ...implementation,
      directory: join(projectDir, implementation.directory),
    }),
  );
  const structure = resolveProjectStructure({
    projectDir,
    srcDir,
    srcExists,
    SDC,
    structureImplementations: absoluteStructureImplementations,
  });
  const componentFiles = componentFilePaths.map((relPath) =>
    sourceEntry(
      join(projectDir, relPath),
      'component',
      structure.componentRootRecords,
    ),
  );
  const globalFiles = globalFilePaths.map((relPath) =>
    sourceEntry(
      join(projectDir, relPath),
      'global',
      structure.globalRootRecords,
    ),
  );

  return {
    projectDir,
    srcDir,
    srcExists,
    isDrupal: platform === 'drupal',
    SDC,
    structureOverrides: structure.structureOverrides,
    structureRoots: absoluteStructureImplementations.map(
      (implementation) => implementation.directory,
    ),
    structureImplementations: absoluteStructureImplementations,
    projectStructure: structure,
    sourceFileIndex: fakeSourceFileIndex({ componentFiles, globalFiles }),
  };
};

const buildRelativeInputs = (ctx) => {
  const inputs = buildInputs(ctx);

  return Object.fromEntries(
    Object.entries(inputs)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => [
        key,
        toPosixPath(relative(ctx.projectDir, value)),
      ]),
  );
};

describe('buildInputs structure outputs', () => {
  let projectDir;

  afterEach(() => {
    if (projectDir) {
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it('preserves Drupal SDC output for src/components projects', () => {
    projectDir = makeTempProject();
    const ctx = buildContext(projectDir, {
      platform: 'drupal',
      SDC: true,
      componentFilePaths: [
        'src/components/card/card.js',
        'src/components/card/card.scss',
      ],
    });

    expect(buildRelativeInputs(ctx)).toMatchInlineSnapshot(`
      {
        "components/card/card": "src/components/card/card.js",
        "components/card/card__style": "src/components/card/card.scss",
      }
    `);
  });

  it('preserves none-platform output for src/components projects', () => {
    projectDir = makeTempProject();
    const ctx = buildContext(projectDir, {
      componentFilePaths: [
        'src/components/card/card.js',
        'src/components/card/card.scss',
        'src/components/card/_partial.scss',
        'src/components/card/card.stories.js',
        'src/components/card/card.component.js',
        'src/components/card/card.min.js',
        'src/components/card/card.test.js',
        'src/components/card/cl-card.scss',
      ],
      globalFilePaths: ['src/base/base.js', 'src/base/base.scss'],
    });

    expect(buildRelativeInputs(ctx)).toMatchInlineSnapshot(`
      {
        "base/base": "src/base/base.js",
        "base/base__style": "src/base/base.scss",
        "components/card/css/card": "src/components/card/card.scss",
        "components/card/js/card": "src/components/card/card.js",
        "storybook/components/card/cl-card__style": "src/components/card/cl-card.scss",
      }
    `);
  });

  it('excludes singular and plural JS documentation files', () => {
    projectDir = makeTempProject();
    const ctx = buildContext(projectDir, {
      componentFilePaths: jsDocumentationEntryPaths,
    });

    expect(buildRelativeInputs(ctx)).toEqual({});
  });

  it('builds JSX component entries with JS output keys for none projects', () => {
    projectDir = makeTempProject();
    const ctx = buildContext(projectDir, {
      componentFilePaths: ['src/components/card/Card.jsx'],
    });

    expect(buildRelativeInputs(ctx)).toMatchInlineSnapshot(`
      {
        "components/card/js/Card": "src/components/card/Card.jsx",
      }
    `);
  });

  it('builds JSX component entries with Drupal SDC output keys', () => {
    projectDir = makeTempProject();
    const ctx = buildContext(projectDir, {
      platform: 'drupal',
      SDC: true,
      componentFilePaths: ['src/components/card/Card.jsx'],
    });

    expect(buildRelativeInputs(ctx)).toMatchInlineSnapshot(`
      {
        "components/card/Card": "src/components/card/Card.jsx",
      }
    `);
  });

  it('excludes JSX story, component, minified, and test files', () => {
    projectDir = makeTempProject();
    const ctx = buildContext(projectDir, {
      componentFilePaths: jsxExclusionEntryPaths,
    });

    expect(buildRelativeInputs(ctx)).toMatchInlineSnapshot(`
      {
        "components/card/js/Card": "src/components/card/Card.jsx",
      }
    `);
  });

  it('excludes singular and plural JSX documentation files', () => {
    projectDir = makeTempProject();
    const ctx = buildContext(projectDir, {
      componentFilePaths: jsxDocumentationEntryPaths,
    });

    expect(buildRelativeInputs(ctx)).toEqual({});
  });

  it('supports canonical root components-only projects', () => {
    projectDir = makeTempProject();
    const ctx = buildContext(projectDir, {
      srcExists: false,
      componentFilePaths: [
        'components/card/card.js',
        'components/card/card.scss',
        'components/card/sb-card.scss',
      ],
    });

    expect(buildRelativeInputs(ctx)).toMatchInlineSnapshot(`
      {
        "components/card/css/card": "components/card/card.scss",
        "components/card/js/card": "components/card/card.js",
        "storybook/components/card/sb-card__style": "components/card/sb-card.scss",
      }
    `);
  });

  it('routes scripts and styles by the innermost named root without losing same-name entries', () => {
    projectDir = makeTempProject();
    const ctx = buildContext(projectDir, {
      structureImplementations: [
        {
          name: 'layout',
          directory: 'app/design',
          storybook: ['docs/**/*', 'guide.*', 'unused'],
        },
        { name: 'preview', directory: 'app/design/demo', storybook: true },
      ],
      componentFilePaths: [
        'app/design/grid.js',
        'app/design/grid.scss',
        'app/design/docs/module.jsx',
        'app/design/guide.scss',
        'app/design/demo/tile.js',
        'app/design/demo/tile.scss',
        'app/design/demo/tile.stories.js',
        'app/design/demo/_partial.scss',
        'app/design/cl-theme.js',
        'app/design/sb-panel.scss',
      ],
    });
    expect(buildRelativeInputs(ctx)).toEqual({
      'layout/grid': 'app/design/grid.js',
      'layout/grid__style': 'app/design/grid.scss',
      'storybook/layout/docs/module': 'app/design/docs/module.jsx',
      'storybook/layout/guide__style': 'app/design/guide.scss',
      'storybook/preview/tile': 'app/design/demo/tile.js',
      'storybook/preview/tile__style': 'app/design/demo/tile.scss',
      'storybook/layout/cl-theme': 'app/design/cl-theme.js',
      'storybook/layout/sb-panel__style': 'app/design/sb-panel.scss',
    });
  });

  it('keeps distinct root names and filenames with dots and spaces', () => {
    projectDir = makeTempProject();
    const ctx = buildContext(projectDir, {
      structureImplementations: [{ name: 'design.core', directory: 'src/ui' }],
      componentFilePaths: [
        'src/ui/type.print.scss',
        'src/ui/typeprint.scss',
        'src/ui/large text/sb-type.js',
      ],
    });
    expect(buildRelativeInputs(ctx)).toEqual({
      'design.core/type.print__style': 'src/ui/type.print.scss',
      'design.core/typeprint__style': 'src/ui/typeprint.scss',
      'storybook/design.core/large text/sb-type':
        'src/ui/large text/sb-type.js',
    });
  });

  it('uses the discovered directory as the root in a fallback project', () => {
    projectDir = makeTempProject();
    const ctx = buildContext(projectDir, {
      globalFilePaths: [
        'src/typography/sub/type.scss',
        'src/layout/grid/sb-demo.js',
      ],
    });
    expect(buildRelativeInputs(ctx)).toEqual({
      'typography/sub/type__style': 'src/typography/sub/type.scss',
      'storybook/layout/grid/sb-demo': 'src/layout/grid/sb-demo.js',
    });
  });

  it('routes declared component entries separately from other named roots', () => {
    projectDir = makeTempProject();
    const ctx = buildContext(projectDir, {
      platform: 'drupal',
      structureImplementations: [
        { name: 'components', directory: 'src/components' },
        { name: 'foundation', directory: 'src/foundation' },
        { name: 'layout', directory: 'src/layout' },
        { name: 'tokens', directory: 'src/tokens' },
      ],
      componentFilePaths: [
        'src/components/button/button.js',
        'src/components/button/button.scss',
        'src/components/button/cl-button.scss',
        'src/foundation/colors/colors.js',
        'src/foundation/colors/colors.scss',
        'src/layout/grid/sb-grid.scss',
      ],
    });

    expect(buildRelativeInputs(ctx)).toMatchInlineSnapshot(`
      {
        "css/button/button": "src/components/button/button.scss",
        "foundation/colors/colors": "src/foundation/colors/colors.js",
        "foundation/colors/colors__style": "src/foundation/colors/colors.scss",
        "js/button/button": "src/components/button/button.js",
        "storybook/components/button/cl-button__style": "src/components/button/cl-button.scss",
        "storybook/layout/grid/sb-grid__style": "src/layout/grid/sb-grid.scss",
      }
    `);
  });
});
