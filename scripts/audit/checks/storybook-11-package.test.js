/**
 * @file Tests for Storybook 11 package manifest audit findings.
 */

import { readFileSync } from 'node:fs';
import { applyAuditFixes } from '../fix.js';
import { readStorybook11Package } from './storybook-11-package.js';
import {
  makeTempProject,
  removeTempProject,
  writeFile,
} from '../test-utils.js';

describe('readStorybook11Package', () => {
  let projectDir;

  beforeEach(() => {
    projectDir = makeTempProject();
  });

  afterEach(() => {
    removeTempProject(projectDir);
  });

  it('returns package names and reports the unsupported test runner at its declaration', () => {
    const filePath = writeFile(
      projectDir,
      'package.json',
      [
        '{',
        '  "devDependencies": {',
        '    "@storybook/test-runner": "^0.24.0",',
        '    "@testing-library/dom": "^10.0.0"',
        '  },',
        '  "dependencies": { "@testing-library/react": "^16.0.0" },',
        '  "peerDependencies": { "@testing-library/user-event": "^14.0.0" },',
        '  "optionalDependencies": { "@testing-library/jest-dom": "^6.0.0" }',
        '}',
      ].join('\n'),
    );

    const { findings, packageNames } = readStorybook11Package(projectDir);

    expect(packageNames).toEqual(
      new Set([
        '@storybook/test-runner',
        '@testing-library/dom',
        '@testing-library/react',
        '@testing-library/user-event',
        '@testing-library/jest-dom',
      ]),
    );
    expect(findings).toEqual([
      expect.objectContaining({
        id: 'storybook-11-test-runner',
        severity: 'warn',
        filePath,
        line: 3,
        message: expect.stringContaining('Vitest addon'),
      }),
    ]);
  });

  it('reports only --no-open arguments on Storybook dev commands', () => {
    const manifest = {
      scripts: {
        develop:
          'npm run check-node-version && NODE_OPTIONS=--no-deprecation storybook dev -p 6006 --no-open --exact-port',
        preview: 'npx --yes storybook@11 dev "--no-open"',
        windows: 'node_modules\\.bin\\storybook.cmd dev --no-open',
        text: 'echo "storybook dev --no-open"',
        escaped: 'echo "text \\"; storybook dev --no-open; still quoted"',
        unrelated: 'vite dev --no-open',
        after: 'storybook dev && vite --no-open',
        build: 'storybook build --no-open',
        forwarded: 'storybook dev -- --no-open',
        open: 'storybook dev --open',
      },
    };
    const filePath = writeFile(
      projectDir,
      'package.json',
      JSON.stringify(manifest, null, 2),
    );
    const { findings } = readStorybook11Package(projectDir);

    expect(
      findings.map(({ id, severity, filePath, line }) => ({
        id,
        severity,
        filePath,
        line,
      })),
    ).toEqual(
      [3, 4, 5].map((line) => ({
        id: 'storybook-11-no-open',
        severity: 'warn',
        filePath,
        line,
      })),
    );
    expect(findings[0].message).toContain('scripts.develop');
    expect(findings[0].message).toContain('Browser launch is opt-in');
  });

  it('removes only Storybook dev flags and preserves other commands and shell quoting', () => {
    const before = {
      develop:
        'storybook dev --label "" --no-open --port 6006 && vite --no-open',
      chained:
        'npx --yes storybook@11 dev "--no-open" --no-open; storybook dev --no-open -- --no-open',
      windows: 'node_modules\\.bin\\storybook.cmd dev --no-open',
      text: 'echo "storybook dev --no-open"',
    };
    const filePath = writeFile(
      projectDir,
      'package.json',
      JSON.stringify({ scripts: before }, null, 2),
    );
    const { findings } = readStorybook11Package(projectDir);

    expect(applyAuditFixes(findings, { projectDir }).applied).toHaveLength(3);
    expect(JSON.parse(readFileSync(filePath, 'utf8')).scripts).toEqual({
      develop: 'storybook dev --label "" --port 6006 && vite --no-open',
      chained: 'npx --yes storybook@11 dev; storybook dev -- --no-open',
      windows: 'node_modules\\.bin\\storybook.cmd dev',
      text: before.text,
    });
    expect(readStorybook11Package(projectDir).findings).toEqual([]);
  });

  it('returns an empty set when package.json is absent', () => {
    expect(readStorybook11Package(projectDir)).toEqual({
      packageNames: new Set(),
      findings: [],
    });
  });

  it.each(['', '{ broken', 'null', '[]'])(
    'leaves unreadable or non-object manifests to the other audit checks',
    (source) => {
      writeFile(projectDir, 'package.json', source);
      expect(readStorybook11Package(projectDir)).toEqual({
        findings: [],
      });
    },
  );
});
