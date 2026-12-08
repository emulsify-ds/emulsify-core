/**
 * @file Tests for project preview annotations and their merge rules.
 */

import {
  mergePreviewAnnotations,
  mergePreviewParameters,
  normalizePreviewAnnotations,
  normalizePreviewOverrideModule,
} from './preview-parameters.js';

function makeAnnotations() {
  return {
    decorators: [jest.fn()],
    loaders: [jest.fn()],
    beforeEach: [jest.fn()],
    beforeAll: [jest.fn()],
    argTypesEnhancers: [jest.fn()],
    globalTypes: { density: { toolbar: { items: ['spacious', 'compact'] } } },
    initialGlobals: { density: 'compact' },
    args: { name: 'Preview' },
    argTypes: { name: { control: 'text' } },
    tags: ['preview'],
  };
}

describe('project preview annotations', () => {
  let warn;

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('accepts all supported named annotations and keeps the Core applier reserved', () => {
    const annotations = makeAnnotations();
    const module = { ...annotations, applyDecorators: jest.fn() };

    expect(
      normalizePreviewOverrideModule(module, { warnOnIgnored: true }),
    ).toEqual({});
    expect(warn).not.toHaveBeenCalled();
    expect(normalizePreviewAnnotations(module)).toEqual(annotations);
  });

  it('accepts a default annotations object and uses named values when both are provided', () => {
    const project = makeAnnotations();
    const defaultExport = {
      ...project,
      parameters: { layout: 'padded' },
      applyDecorators: jest.fn(),
    };
    const decorators = [jest.fn()];
    const parameters = { layout: 'centered' };
    const module = { default: defaultExport, decorators, parameters };

    expect(normalizePreviewAnnotations(module)).toEqual({
      ...project,
      decorators,
    });
    expect(normalizePreviewOverrideModule(module)).toBe(parameters);
    expect(normalizePreviewOverrideModule({ default: defaultExport })).toBe(
      defaultExport.parameters,
    );
  });

  it.each([
    ['args', () => ({ label: 'legacy' })],
    ['decorators', () => [jest.fn()]],
  ])('keeps a flat default %s key as a preview parameter', (key, value) => {
    const parameters = { [key]: value() };
    const module = { default: parameters };

    expect(normalizePreviewOverrideModule(module)).toBe(parameters);
    expect(normalizePreviewAnnotations(module)).toEqual({});
  });

  it('keeps all keys of an annotation-shaped flat default as parameters', () => {
    const parameters = { ...makeAnnotations(), applyDecorators: jest.fn() };
    const module = { default: parameters };

    expect(
      normalizePreviewOverrideModule(module, { warnOnIgnored: true }),
    ).toBe(parameters);
    expect(warn).not.toHaveBeenCalled();
    expect(normalizePreviewAnnotations(module)).toEqual({});
  });

  it('leaves a mixed flat default export intact as legacy parameters', () => {
    const parameters = {
      layout: 'padded',
      args: { name: 'Legacy' },
      tags: ['legacy'],
    };
    const decorators = [jest.fn()];
    const module = { default: parameters, decorators };
    const coreParameters = {
      layout: 'fullscreen',
      a11y: { config: { detailedReport: true, rules: [] } },
    };

    expect(normalizePreviewOverrideModule(module)).toBe(parameters);
    expect(normalizePreviewAnnotations(module)).toEqual({ decorators });
    expect(
      JSON.stringify(
        mergePreviewParameters(
          coreParameters,
          normalizePreviewOverrideModule(module),
        ),
      ),
    ).toBe(JSON.stringify(mergePreviewParameters(coreParameters, parameters)));
  });

  it('preserves a directly supplied mixed parameters object', () => {
    const parameters = { layout: 'centered', args: { name: 'Legacy' } };

    expect(normalizePreviewOverrideModule(parameters)).toBe(parameters);
  });

  it('imports singleton lifecycle hooks and ignores malformed annotation values', () => {
    const beforeAll = jest.fn();
    const beforeEach = jest.fn();
    const module = {
      beforeAll,
      beforeEach,
      decorators: ['invalid'],
      initialGlobals: null,
      tags: [1],
    };

    expect(normalizePreviewAnnotations(module)).toEqual({
      beforeAll: [beforeAll],
      beforeEach: [beforeEach],
    });
  });

  it('keeps empty and missing overrides free of new effective defaults', () => {
    for (const module of [undefined, {}, { default: {} }, { parameters: {} }]) {
      expect(normalizePreviewAnnotations(module)).toEqual({});
    }
    expect(mergePreviewAnnotations()).toEqual({});
  });

  it('warns when the module has only invalid annotations', () => {
    normalizePreviewOverrideModule(
      { decorators: ['invalid'] },
      { warnOnIgnored: true },
    );

    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/Found exports: decorators/),
    );
  });
});

describe('mergePreviewAnnotations', () => {
  it('keeps Core entries first, shallowly merges objects, and deduplicates tags', () => {
    const core = makeAnnotations();
    const project = makeAnnotations();
    core.globalTypes.language = { toolbar: { items: ['en'] } };
    core.initialGlobals.language = 'en';
    core.args.description = 'Core';
    core.argTypes.description = { control: 'text' };
    project.globalTypes.density = { description: 'Project' };
    project.initialGlobals.density = 'spacious';
    project.args.name = 'Project';
    project.argTypes.name = { description: 'Project' };
    project.tags.push('project');

    expect(mergePreviewAnnotations(core, project)).toEqual({
      decorators: [...core.decorators, ...project.decorators],
      loaders: [...core.loaders, ...project.loaders],
      beforeEach: [...core.beforeEach, ...project.beforeEach],
      beforeAll: [...core.beforeAll, ...project.beforeAll],
      argTypesEnhancers: [
        ...core.argTypesEnhancers,
        ...project.argTypesEnhancers,
      ],
      globalTypes: {
        density: { description: 'Project' },
        language: core.globalTypes.language,
      },
      initialGlobals: { density: 'spacious', language: 'en' },
      args: { name: 'Project', description: 'Core' },
      argTypes: {
        name: { description: 'Project' },
        description: core.argTypes.description,
      },
      tags: ['preview', 'project'],
    });
  });
});
