/**
 * @file Tests for the Core import audit check.
 */

import corePackage from '../../../../package.json' with { type: 'json' };
import { auditCoreImports } from '../core-imports.js';
import { resetFileReadCache } from '../../lib/files.js';
import {
  makeTempProject,
  removeTempProject,
  writeFile,
} from '../../test-utils.js';

describe('auditCoreImports', () => {
  let projectDir;

  beforeEach(() => {
    projectDir = makeTempProject();
    resetFileReadCache();
  });

  afterEach(() => {
    removeTempProject(projectDir);
  });

  it('accepts every Core export but warns on a nearby private path', () => {
    const imports = Object.keys(corePackage.exports).map(
      (key) => `import "${key.replace(/^\./, '@emulsify/core')}";`,
    );
    const privatePath = '@emulsify/core/storybook/twig/asset-source-runtime';
    const codeFile = writeFile(
      projectDir,
      'src/imports.js',
      [...imports, `import "${privatePath}";`].join('\n'),
    );

    const findings = auditCoreImports({ codeFiles: [codeFile] });

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      id: 'internal-core-import',
      severity: 'warn',
      line: imports.length + 1,
      message: expect.stringContaining(privatePath),
    });
  });

  it('reports direct imports of Emulsify Core internals', () => {
    const codeFile = writeFile(
      projectDir,
      'src/components/card/card.stories.js',
      'import { renderTwig } from "@emulsify/core/src/storybook/render-twig.js";',
    );

    const findings = auditCoreImports({ codeFiles: [codeFile] });

    expect(findings[0]).toMatchObject({
      id: 'internal-core-import',
      line: 1,
    });
  });
});
