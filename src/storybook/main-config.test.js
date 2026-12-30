/**
 * @file Tests for Storybook main configuration override helpers.
 */

import * as legacyMain from '../../.storybook/__fixtures__/legacy-ui-kit/main.js';
import {
  applyStorybookConfigOverrides,
  mergeStorybookAddons,
  normalizeStorybookConfigOverrideModule,
} from './main-config.js';

describe('Storybook main config overrides', () => {
  const baseConfig = {
    addons: [
      '@storybook/addon-a11y',
      '@storybook/addon-links',
      '@storybook/addon-themes',
    ],
    framework: {
      name: '@storybook/react-vite',
      options: {},
    },
  };

  it('appends project addons after Emulsify defaults', () => {
    expect(
      mergeStorybookAddons(baseConfig.addons, ['@storybook/addon-viewport']),
    ).toEqual([
      '@storybook/addon-a11y',
      '@storybook/addon-links',
      '@storybook/addon-themes',
      '@storybook/addon-viewport',
    ]);
  });

  it('replaces default addon entries with project options for the same addon', () => {
    expect(
      mergeStorybookAddons(baseConfig.addons, [
        {
          name: '@storybook/addon-a11y',
          options: { manual: true },
        },
      ]),
    ).toEqual([
      {
        name: '@storybook/addon-a11y',
        options: { manual: true },
      },
      '@storybook/addon-links',
      '@storybook/addon-themes',
    ]);
  });

  it('can replace the default addon list when requested', () => {
    expect(
      mergeStorybookAddons(baseConfig.addons, ['@storybook/addon-viewport'], {
        replace: true,
      }),
    ).toEqual(['@storybook/addon-viewport']);
  });

  it('normalizes project main override modules', () => {
    const extendConfig = jest.fn();

    expect(
      normalizeStorybookConfigOverrideModule({
        default: { addons: ['example-addon'] },
        extendConfig,
        replaceAddons: true,
      }),
    ).toEqual({
      config: { addons: ['example-addon'] },
      extendConfig,
      replaceAddons: true,
    });
  });

  it('applies addon and config overrides without dropping defaults', async () => {
    await expect(
      applyStorybookConfigOverrides(baseConfig, {
        config: {
          addons: ['@storybook/addon-viewport'],
          docs: { autodocs: true },
        },
      }),
    ).resolves.toEqual({
      ...baseConfig,
      addons: [
        '@storybook/addon-a11y',
        '@storybook/addon-links',
        '@storybook/addon-themes',
        '@storybook/addon-viewport',
      ],
      docs: { autodocs: true },
    });
  });

  it.each(['previewHead', 'managerHead'])(
    'passes Core HTML and Storybook options to the project %s hook synchronously',
    async (hook) => {
      const options = { configType: 'DEVELOPMENT' };
      const core = jest.fn((head) => head + '<meta name="core">');
      const project = jest.fn((head) => head + '<meta name="project">');
      const merged = await applyStorybookConfigOverrides(
        { [hook]: core },
        { config: { [hook]: project } },
      );

      expect(merged[hook]('<title>Story</title>', options)).toBe(
        '<title>Story</title><meta name="core"><meta name="project">',
      );
      expect(core).toHaveBeenCalledWith('<title>Story</title>', options);
      expect(project).toHaveBeenCalledWith(
        '<title>Story</title><meta name="core">',
        options,
      );
    },
  );

  it('awaits Core viteFinal before applying the hook from a project factory', async () => {
    const options = { configType: 'PRODUCTION' };
    const core = jest.fn(async (config) => ({ ...config, plugins: ['twig'] }));
    const project = jest.fn(async (config) => ({ ...config, base: './' }));
    const merged = await applyStorybookConfigOverrides(
      { viteFinal: core },
      { config: async () => ({ viteFinal: project }) },
    );

    await expect(
      merged.viteFinal({ mode: 'production' }, options),
    ).resolves.toEqual({
      mode: 'production',
      plugins: ['twig'],
      base: './',
    });
    expect(core).toHaveBeenCalledWith({ mode: 'production' }, options);
    expect(project).toHaveBeenCalledWith(
      { mode: 'production', plugins: ['twig'] },
      options,
    );
  });

  it('lets extendConfig replace a composed hook completely', async () => {
    const replacement = () => 'replacement';
    const merged = await applyStorybookConfigOverrides(
      { managerHead: () => 'core' },
      {
        config: { managerHead: () => 'project' },
        extendConfig: (config) => ({ ...config, managerHead: replacement }),
      },
    );
    expect(merged.managerHead).toBe(replacement);
  });

  it('passes context to config factories and extendConfig', async () => {
    const env = { platform: 'none' };
    const extendConfig = jest.fn((config, context) => ({
      ...config,
      staticDirs: [context.env.platform],
    }));

    await expect(
      applyStorybookConfigOverrides(
        baseConfig,
        {
          config: ({ env: contextEnv }) => ({
            addons: [`addon-${contextEnv.platform}`],
          }),
          extendConfig,
        },
        { env },
      ),
    ).resolves.toEqual({
      ...baseConfig,
      addons: [
        '@storybook/addon-a11y',
        '@storybook/addon-links',
        '@storybook/addon-themes',
        'addon-none',
      ],
      staticDirs: ['none'],
    });
    expect(extendConfig).toHaveBeenCalled();
  });
});

describe('ignored Storybook main module diagnostics', () => {
  let warn;

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('reports the UI Kit main export once without applying it', () => {
    const options = { warnOnIgnored: true };

    expect(
      normalizeStorybookConfigOverrideModule(legacyMain, options).config,
    ).toEqual({});
    normalizeStorybookConfigOverrideModule(legacyMain, options);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /main\.js.*configOverrides.*default export.*extension-points\.md/,
      ),
    );
  });

  it('distinguishes an empty main module from an absent one', () => {
    const options = { warnOnIgnored: true };

    normalizeStorybookConfigOverrideModule(undefined, options);
    expect(warn).not.toHaveBeenCalled();

    expect(normalizeStorybookConfigOverrideModule({}, options).config).toEqual(
      {},
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Found exports: (none)'),
    );
  });

  it.each([
    { default: {} },
    { default: () => ({}) },
    { extendConfig: () => ({}) },
    { replaceAddons: true },
  ])('accepts the supported main module %j without warning', (module) => {
    normalizeStorybookConfigOverrideModule(module, { warnOnIgnored: true });

    expect(warn).not.toHaveBeenCalled();
  });
});
