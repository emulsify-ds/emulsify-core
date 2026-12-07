/**
 * @file Tests for shared Storybook runtime helpers.
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';

async function loadUtils(env) {
  jest.resetModules();
  if (env) {
    globalThis.__EMULSIFY_ENV__ = env;
  } else {
    delete globalThis.__EMULSIFY_ENV__;
  }

  return import('./utils.js');
}

describe('Storybook utility helpers', () => {
  let importMetaGlob;
  let logError;

  beforeEach(() => {
    importMetaGlob = jest.fn(() => ({}));
    logError = jest.spyOn(console, 'error').mockImplementation(() => {});
    globalThis.__viteImportMetaGlob = importMetaGlob;
  });

  afterEach(() => {
    delete globalThis.__EMULSIFY_ENV__;
    delete globalThis.__viteImportMetaGlob;
    logError.mockRestore();
  });

  it('loads dist CSS through Vite CSS imports for the none adapter', async () => {
    const { fetchCSSFiles } = await loadUtils();

    await fetchCSSFiles();

    // The none adapter should use Vite's native CSS glob import, not link injection.
    expect(importMetaGlob).toHaveBeenCalledTimes(1);
    expect(importMetaGlob).toHaveBeenCalledWith('../../../../dist/**/*.css', {
      eager: true,
    });
    expect(logError).not.toHaveBeenCalled();
  });

  it('loads mirrored component CSS and shared dist CSS when the adapter enables it', async () => {
    const { fetchCSSFiles } = await loadUtils({
      platformAdapter: {
        storybook: {
          loadMirroredComponentCss: true,
        },
      },
    });

    await fetchCSSFiles();

    // Mirrored component CSS replaces only the generated dist component output.
    expect(importMetaGlob).toHaveBeenCalledTimes(2);
    expect(importMetaGlob).toHaveBeenCalledWith(
      '../../../../components/**/*.css',
      { eager: true },
    );
    expect(importMetaGlob).toHaveBeenCalledWith(
      ['../../../../dist/**/*.css', '!../../../../dist/components/**/*.css'],
      { eager: true },
    );
    expect(logError).not.toHaveBeenCalled();
  });

  it.each([
    ['dist', false],
    ['components', true],
  ])(
    'logs a failed %s import and resolves without CSS',
    async (loader, mirrored) => {
      const { fetchCSSFiles } = await loadUtils({
        platformAdapter: { storybook: { loadMirroredComponentCss: mirrored } },
      });
      importMetaGlob.mockImplementationOnce(() => {
        throw new Error('Broken stylesheet');
      });

      await expect(fetchCSSFiles()).resolves.toBeUndefined();

      expect(logError).toHaveBeenCalledTimes(1);
      expect(logError).toHaveBeenCalledWith(
        `[emulsify] Storybook CSS import failed in the ${loader} loader. Broken stylesheet\nSet parameters.emulsify.loadAllCSS to false and import your own CSS from a preview override.`,
      );
    },
  );

  it('skips eager CSS loading when parameters disable it', async () => {
    const { fetchCSSFiles, getLoadAllCSS } = await loadUtils();

    expect(getLoadAllCSS()).toBe(true);
    expect(getLoadAllCSS({ emulsify: { loadAllCSS: false } })).toBe(false);
    await fetchCSSFiles({ emulsify: { loadAllCSS: false } });

    expect(importMetaGlob).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it('keeps eager CSS globs out of the branching utility module', () => {
    const source = readFileSync(
      fileURLToPath(new URL('./utils.js', import.meta.url)),
      'utf8',
    );

    expect(source).not.toContain('import.meta.glob(');
  });
});
