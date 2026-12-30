/**
 * @file Tests for optional Twig.js extension resolution.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import Twig from 'twig';
import { toPosixPath } from '../../utils/paths.js';
import {
  DRUPAL_TWIG_FILTERS_MODULE_SPECIFIER,
  generateTwigExtensionInstallersModule,
  installProjectTwigExtensions,
  shouldRegisterDrupalTwigFilters,
  twigExtensionModuleSpecifiers,
} from './extensions.js';

describe('project Twig installers', () => {
  let projectDir;
  let file;

  beforeEach(() => {
    projectDir = mkdtempSync(join(tmpdir(), 'emulsify-twig-'));
    file = join(projectDir, 'config/emulsify-core/twig/extensions.js');
  });

  afterEach(() => {
    rmSync(projectDir, { force: true, recursive: true });
  });

  function writeInstaller() {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      `
      export default function install(Twig) {
        Twig.extendFunction('project_name', () => 'Example');
        Twig.extendFilter('project_label', value => '[' + value + ']');
      }
    `,
    );
  }

  it('keeps the installer optional in Node and the browser', () => {
    const twig = Twig.factory();
    expect(installProjectTwigExtensions(twig, { projectDir })).toBe(twig);
    expect(twigExtensionModuleSpecifiers({ projectDir })).toEqual([]);
  });

  it('registers functions and filters on each isolated Twig instance', () => {
    writeInstaller();
    for (const twig of [Twig.factory(), Twig.factory()]) {
      installProjectTwigExtensions(twig, { projectDir });
      const template = twig.twig({
        data: '{{ project_name()|project_label }}',
        rethrow: true,
      });
      expect(template.render()).toBe('[Example]');
    }
  });

  it('prebundles the Drupal installer but leaves the project installer as source', () => {
    writeInstaller();
    const script = `
      import { createViteFinal } from './.storybook/main-vite.js';
      const config = await createViteFinal({
        projectDir: ${JSON.stringify(projectDir)},
        registerDrupalTwigFilters: true,
      })({ mode: 'development' });
      console.log(JSON.stringify(config.optimizeDeps.include));
    `;
    const include = JSON.parse(
      execFileSync(
        process.execPath,
        ['--input-type=module', '--eval', script],
        {
          encoding: 'utf8',
        },
      ),
    );
    expect(include).toContain(DRUPAL_TWIG_FILTERS_MODULE_SPECIFIER);
    expect(include).not.toContain(toPosixPath(file));
  });

  it('imports the project installer after any Drupal installer', () => {
    writeInstaller();
    const env = { projectDir, registerDrupalTwigFilters: true };
    const path = toPosixPath(file);
    expect(twigExtensionModuleSpecifiers({ projectDir })).toEqual([path]);
    expect(twigExtensionModuleSpecifiers(env)).toEqual([
      DRUPAL_TWIG_FILTERS_MODULE_SPECIFIER,
      path,
    ]);
    expect(generateTwigExtensionInstallersModule(env)).toContain(
      `import twigExtension1 from ${JSON.stringify(path)};`,
    );
    const twig = { extendFunction: jest.fn(), extendFilter: jest.fn() };
    installProjectTwigExtensions(twig, env);
    expect(twig.extendFilter).toHaveBeenLastCalledWith(
      'project_label',
      expect.any(Function),
    );
  });
});

describe('Twig.js extension configuration', () => {
  it('enables Drupal filters from the platform adapter or explicit Storybook config', () => {
    expect(
      shouldRegisterDrupalTwigFilters({
        platformAdapter: {
          storybook: {
            registerDrupalTwigFilters: true,
          },
        },
      }),
    ).toBe(true);

    expect(
      shouldRegisterDrupalTwigFilters({
        projectConfig: {
          storybook: {
            registerDrupalTwigFilters: true,
          },
        },
      }),
    ).toBe(true);
  });

  it('lets project config explicitly disable platform Drupal filters', () => {
    expect(
      shouldRegisterDrupalTwigFilters({
        projectConfig: {
          storybook: {
            registerDrupalTwigFilters: false,
          },
        },
        platformAdapter: {
          storybook: {
            registerDrupalTwigFilters: true,
          },
        },
      }),
    ).toBe(false);
  });

  it('includes the Drupal installer only when Drupal filters are enabled', () => {
    expect(twigExtensionModuleSpecifiers({})).toEqual([]);
    expect(
      twigExtensionModuleSpecifiers({
        registerDrupalTwigFilters: true,
      }),
    ).toEqual([DRUPAL_TWIG_FILTERS_MODULE_SPECIFIER]);

    expect(generateTwigExtensionInstallersModule({})).not.toContain(
      DRUPAL_TWIG_FILTERS_MODULE_SPECIFIER,
    );
    expect(
      generateTwigExtensionInstallersModule({
        registerDrupalTwigFilters: true,
      }),
    ).toContain(DRUPAL_TWIG_FILTERS_MODULE_SPECIFIER);
  });

  it('registers configured Drupal filters on a Node-side Twig instance', () => {
    const Twig = {
      extendFilter: jest.fn(),
      extendFunction: jest.fn(),
    };

    installProjectTwigExtensions(Twig, {
      registerDrupalTwigFilters: true,
    });

    expect(Twig.extendFilter).toHaveBeenCalledWith(
      'clean_id',
      expect.any(Function),
    );
    expect(Twig.extendFunction).toHaveBeenCalledWith(
      'attach_library',
      expect.any(Function),
    );
  });
});
