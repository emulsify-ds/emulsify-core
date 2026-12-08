/**
 * @file Tests for Storybook preview parameter override helpers.
 */

import * as legacyPreview from '../../.storybook/__fixtures__/legacy-ui-kit/preview.js';
import {
  mergePreviewParameters,
  normalizePreviewOverrideModule,
} from './preview-parameters.js';

describe('preview parameter overrides', () => {
  const defaultParams = {
    actions: { argTypesRegex: '^on[A-Z].*' },
    a11y: {
      config: {
        detailedReport: true,
        detailedReportOptions: { html: true },
        rules: [{ id: 'color-contrast', enabled: true }],
      },
    },
    layout: 'fullscreen',
  };

  it('keeps defaults when no preview override module is present', () => {
    expect(mergePreviewParameters(defaultParams, undefined)).toEqual(
      defaultParams,
    );
    expect(normalizePreviewOverrideModule()).toEqual({});
  });

  it('normalizes default-exported parameter objects', () => {
    expect(
      normalizePreviewOverrideModule({
        default: {
          layout: 'centered',
        },
      }),
    ).toEqual({ layout: 'centered' });
  });

  it('normalizes Storybook-shaped parameter exports', () => {
    expect(
      normalizePreviewOverrideModule({
        parameters: {
          layout: 'padded',
        },
      }),
    ).toEqual({ layout: 'padded' });

    expect(
      normalizePreviewOverrideModule({
        default: {
          parameters: {
            layout: 'centered',
          },
        },
      }),
    ).toEqual({ layout: 'centered' });
  });

  it('merges layout overrides without dropping default a11y parameters', () => {
    expect(
      mergePreviewParameters(defaultParams, { layout: 'centered' }),
    ).toEqual({
      ...defaultParams,
      layout: 'centered',
    });
  });

  it('allows a11y settings to be overridden while preserving nested defaults', () => {
    expect(
      mergePreviewParameters(defaultParams, {
        a11y: {
          config: {
            detailedReport: false,
          },
        },
      }),
    ).toEqual({
      ...defaultParams,
      a11y: {
        config: {
          detailedReport: false,
          detailedReportOptions: { html: true },
          rules: [{ id: 'color-contrast', enabled: true }],
        },
      },
    });
  });
});

describe('ignored preview module diagnostics', () => {
  let warn;

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('reports the UI Kit preview export once without applying its parameters', () => {
    const options = { warnOnIgnored: true };

    expect(
      normalizePreviewOverrideModule(legacyPreview, options).options,
    ).toBeUndefined();
    normalizePreviewOverrideModule(legacyPreview, options);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /preview\.js.*overrideParams.*parameters.*extension-points\.md/,
      ),
    );
  });

  it('distinguishes an empty preview module from an absent one', () => {
    const options = { warnOnIgnored: true };

    normalizePreviewOverrideModule(undefined, options);
    expect(warn).not.toHaveBeenCalled();

    expect(normalizePreviewOverrideModule({}, options)).toEqual({});
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Found exports: (none)'),
    );
  });

  it.each([
    { parameters: { layout: 'padded' } },
    { default: { parameters: {} } },
    { default: { layout: 'centered' } },
    { default: {} },
  ])('accepts the supported preview module %j without warning', (module) => {
    normalizePreviewOverrideModule(module, { warnOnIgnored: true });

    expect(warn).not.toHaveBeenCalled();
  });
});
