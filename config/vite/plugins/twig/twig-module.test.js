/**
 * @file Tests for Twig module plugin compilation and namespace behavior.
 */

import fs from 'fs';
import { dirname, join } from 'path';
import Twig from 'twig';

import { resolveProjectConfig } from '../../project-config.js';
import { toPosixPath } from '../../utils/paths.js';
import twigDrupalFilters from '../../../../src/storybook/twig/drupal-filters.js';
import {
  emulsifyTwigModulePlugin,
  makeTwigNamespaces,
  makeTwigPluginOptions,
  resetTwigOptionCaches,
} from './twig-module.js';
import {
  createGeneratedTwigModuleRender,
  makeEnv,
  makeTempProject,
  renderGeneratedTwigModule,
  transformTwigModule,
  twigEmbed,
  twigInclude,
  writeProjectConfig,
} from '../../test-utils/plugins.js';
import {
  resetVirtualTwigAssetSources,
  setVirtualTwigAssetSources,
} from 'virtual:emulsify-twig-asset-sources';

describe('Twig module plugin', () => {
  let projectDir;

  beforeEach(() => {
    resetTwigOptionCaches();
  });

  afterEach(() => {
    if (projectDir) {
      fs.rmSync(projectDir, { recursive: true, force: true });
    }
    resetTwigOptionCaches();
    resetVirtualTwigAssetSources();
    jest.restoreAllMocks();
  });

  /**
   * Create a Twig module plugin with fresh build-scoped caches.
   *
   * @param {object} env - Emulsify test environment.
   * @returns {import('vite').PluginOption} Initialized Twig module plugin.
   */
  const makeTwigModulePlugin = (env) => {
    const plugin = emulsifyTwigModulePlugin(makeTwigPluginOptions(env));
    plugin.buildStart();
    return plugin;
  };

  const hotUpdate = (
    plugin,
    { environment = {}, type = 'update', ...context },
  ) => plugin.hotUpdate.call({ environment }, { type, ...context });

  const dependencyImportIds = (code) =>
    Array.from(
      code.matchAll(/from ["'](virtual:emulsify-twig-dep:[^"']+)["']/g),
    ).map((match) => match[1]);

  it('builds Twig namespaces for src/components projects', () => {
    projectDir = makeTempProject();
    fs.mkdirSync(join(projectDir, 'src/components'), { recursive: true });
    fs.mkdirSync(join(projectDir, 'src/layout'), { recursive: true });
    fs.mkdirSync(join(projectDir, 'src/tokens'), { recursive: true });

    expect(makeTwigNamespaces(makeEnv(projectDir))).toEqual({
      components: join(projectDir, 'src/components'),
      layout: join(projectDir, 'src/layout'),
      tokens: join(projectDir, 'src/tokens'),
    });
  });

  it('builds Twig namespaces for top-level components projects', () => {
    projectDir = makeTempProject();
    fs.mkdirSync(join(projectDir, 'components'), { recursive: true });
    fs.mkdirSync(join(projectDir, 'layout'), { recursive: true });
    fs.mkdirSync(join(projectDir, 'tokens'), { recursive: true });

    expect(
      makeTwigNamespaces(
        makeEnv(projectDir, {
          srcDir: join(projectDir, 'components'),
          srcExists: false,
        }),
      ),
    ).toEqual({
      components: join(projectDir, 'components'),
      layout: join(projectDir, 'layout'),
      tokens: join(projectDir, 'tokens'),
    });
  });

  it('prefers structure override roots for component namespaces', () => {
    projectDir = makeTempProject();
    const overrideRoot = join(projectDir, 'custom/components');
    fs.mkdirSync(overrideRoot, { recursive: true });
    fs.mkdirSync(join(projectDir, 'src/layout'), { recursive: true });
    fs.mkdirSync(join(projectDir, 'src/tokens'), { recursive: true });

    expect(
      makeTwigNamespaces(
        makeEnv(projectDir, {
          structureOverrides: true,
          structureRoots: [overrideRoot],
        }),
      ),
    ).toEqual({
      components: overrideRoot,
    });
  });

  it('builds Twig namespaces for multiple named structure roots', () => {
    projectDir = makeTempProject();
    writeProjectConfig(projectDir, {
      project: {
        platform: 'none',
      },
      variant: {
        structureImplementations: [
          { name: 'components', directory: './src/components/' },
          { name: 'foundation', directory: './src/foundation/' },
          { name: 'layout', directory: './src/layout/' },
          { name: 'tokens', directory: './src/tokens/' },
        ],
      },
    });
    fs.mkdirSync(join(projectDir, 'src/components'), { recursive: true });
    fs.mkdirSync(join(projectDir, 'src/foundation'), { recursive: true });
    fs.mkdirSync(join(projectDir, 'src/layout'), { recursive: true });
    fs.mkdirSync(join(projectDir, 'src/tokens'), { recursive: true });

    expect(makeTwigNamespaces(resolveProjectConfig(projectDir, {}))).toEqual({
      components: join(projectDir, 'src/components'),
      foundation: join(projectDir, 'src/foundation'),
      layout: join(projectDir, 'src/layout'),
      tokens: join(projectDir, 'src/tokens'),
    });
  });

  it('adds native Emulsify Twig functions to default Twig rendering options', () => {
    projectDir = makeTempProject();
    fs.mkdirSync(join(projectDir, 'src/components'), { recursive: true });

    expect(
      Object.keys(makeTwigPluginOptions(makeEnv(projectDir)).functions),
    ).toEqual(['add_attributes', 'bem']);
  });

  it('lets the Twig module plugin handle HMR instead of Vituum full reloads', () => {
    projectDir = makeTempProject();
    fs.mkdirSync(join(projectDir, 'src/components'), { recursive: true });

    const options = makeTwigPluginOptions(makeEnv(projectDir));

    expect(options.reload(join(projectDir, 'src/components/card.twig'))).toBe(
      false,
    );
    expect(options.reload(join(projectDir, 'src/data/card.json'))).toBe(false);
  });

  it('memoizes Twig namespace and plugin options by env identity', () => {
    projectDir = makeTempProject();
    fs.mkdirSync(join(projectDir, 'src/components'), { recursive: true });

    const env = makeEnv(projectDir);
    const namespaces = makeTwigNamespaces(env);
    const options = makeTwigPluginOptions(env);

    expect(makeTwigNamespaces(env)).toBe(namespaces);
    expect(makeTwigPluginOptions(env)).toBe(options);
  });

  it('can transform the same Twig module more than once', async () => {
    projectDir = makeTempProject();
    const cardFile = join(projectDir, 'src/components/card/card.twig');
    fs.mkdirSync(join(projectDir, 'src/components/card'), {
      recursive: true,
    });
    fs.writeFileSync(cardFile, '<article>{{ title }}</article>');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const first = await transformTwigModule(twigPlugin, cardFile);
    const second = await transformTwigModule(twigPlugin, cardFile);

    expect(first.code).not.toContain('An error occurred whilst compiling');
    expect(second.code).not.toContain('An error occurred whilst compiling');
    expect(second.code).not.toContain(
      'There is already a template with the ID',
    );
    expect(renderGeneratedTwigModule(second.code, { title: 'Card' })).toContain(
      '<article>Card</article>',
    );
  });

  it('compiles each unique Twig path once across shared include trees', async () => {
    projectDir = makeTempProject();
    const firstFile = join(projectDir, 'src/components/first/first.twig');
    const secondFile = join(projectDir, 'src/components/second/second.twig');
    const wrapperFile = join(projectDir, 'src/components/wrapper/wrapper.twig');
    const sharedFile = join(projectDir, 'src/components/shared/shared.twig');
    fs.mkdirSync(join(projectDir, 'src/components/first'), {
      recursive: true,
    });
    fs.mkdirSync(join(projectDir, 'src/components/second'), {
      recursive: true,
    });
    fs.mkdirSync(join(projectDir, 'src/components/wrapper'), {
      recursive: true,
    });
    fs.mkdirSync(join(projectDir, 'src/components/shared'), {
      recursive: true,
    });
    fs.writeFileSync(sharedFile, '<span>{{ label }}</span>');
    fs.writeFileSync(
      wrapperFile,
      [twigInclude(sharedFile), twigInclude(sharedFile)].join('\n'),
    );
    fs.writeFileSync(
      firstFile,
      [twigInclude(wrapperFile), twigInclude(sharedFile)].join('\n'),
    );
    fs.writeFileSync(
      secondFile,
      [twigInclude(wrapperFile), twigInclude(sharedFile)].join('\n'),
    );

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const factorySpy = jest.spyOn(Twig, 'factory');
    await transformTwigModule(twigPlugin, firstFile);
    await transformTwigModule(twigPlugin, secondFile);

    expect(factorySpy).toHaveBeenCalledTimes(
      new Set([firstFile, secondFile, wrapperFile, sharedFile]).size,
    );
  });

  it('uses the compile cache when an unchanged file is transformed twice', async () => {
    projectDir = makeTempProject();
    const cardFile = join(projectDir, 'src/components/card/card.twig');
    fs.mkdirSync(join(projectDir, 'src/components/card'), {
      recursive: true,
    });
    fs.writeFileSync(cardFile, '<article>{{ title }}</article>');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const factorySpy = jest.spyOn(Twig, 'factory');

    await transformTwigModule(twigPlugin, cardFile);
    expect(factorySpy).toHaveBeenCalledTimes(1);

    factorySpy.mockClear();
    await transformTwigModule(twigPlugin, cardFile);

    expect(factorySpy).not.toHaveBeenCalled();
  });

  it('memoizes filesystem probes for repeated include resolution tuples', async () => {
    projectDir = makeTempProject();
    const componentDir = join(projectDir, 'src/components/card');
    const srcDir = join(projectDir, 'src');
    const firstFile = join(componentDir, 'first.twig');
    const secondFile = join(componentDir, 'second.twig');
    const thirdFile = join(componentDir, 'third.twig');
    fs.mkdirSync(componentDir, { recursive: true });
    fs.writeFileSync(firstFile, twigInclude('./missing'));
    fs.writeFileSync(secondFile, twigInclude('./missing'));
    fs.writeFileSync(thirdFile, twigInclude('./missing'));

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const statSpy = jest.spyOn(fs, 'statSync');
    const candidatePaths = new Set([
      join(componentDir, 'missing'),
      join(componentDir, 'missing.twig'),
      join(componentDir, 'missing.html.twig'),
      join(componentDir, 'missing/missing.twig'),
      join(componentDir, 'missing/missing.html.twig'),
      join(srcDir, 'missing'),
      join(srcDir, 'missing.twig'),
      join(srcDir, 'missing.html.twig'),
      join(srcDir, 'missing/missing.twig'),
      join(srcDir, 'missing/missing.html.twig'),
    ]);
    /**
     * Count only statSync calls for the repeated missing include candidates.
     *
     * @returns {number} Number of filesystem probes for the missing include.
     */
    const candidateStatCount = () =>
      statSpy.mock.calls.filter(([filePath]) => candidatePaths.has(filePath))
        .length;

    await transformTwigModule(twigPlugin, firstFile);
    const afterFirstTransform = candidateStatCount();
    await transformTwigModule(twigPlugin, secondFile);
    const afterSecondTransform = candidateStatCount();

    expect(afterFirstTransform).toBeLessThanOrEqual(candidatePaths.size);
    expect(afterSecondTransform).toBe(afterFirstTransform);

    hotUpdate(twigPlugin, { file: firstFile, environment: {} });
    await transformTwigModule(twigPlugin, thirdFile);

    expect(candidateStatCount()).toBeGreaterThan(afterSecondTransform);
  });

  it('does not disable Twig caching in emitted module source', async () => {
    projectDir = makeTempProject();
    const cardFile = join(projectDir, 'src/components/card/card.twig');
    fs.mkdirSync(join(projectDir, 'src/components/card'), {
      recursive: true,
    });
    fs.writeFileSync(cardFile, '<article>{{ title }}</article>');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, cardFile);

    expect(transformed.code).not.toContain('Twig.cache(false)');
  });

  it('emits deterministic module source after async compilation', async () => {
    projectDir = makeTempProject();
    const components = join(projectDir, 'src/components');
    const parentFile = join(components, 'parent/parent.twig');
    const sharedFile = join(components, 'shared/shared.twig');
    fs.mkdirSync(dirname(parentFile), { recursive: true });
    fs.mkdirSync(dirname(sharedFile), { recursive: true });
    fs.writeFileSync(parentFile, twigInclude(toPosixPath(sharedFile)));
    fs.writeFileSync(sharedFile, '<span>{{ label }}</span>');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, parentFile);
    // Native paths appear as JSON in namespaces and as URI components in imports.
    const normalizedCode = transformed.code
      .replaceAll(
        JSON.stringify(components),
        JSON.stringify('<projectDir>/src/components'),
      )
      .replaceAll(
        encodeURIComponent(sharedFile),
        encodeURIComponent('<projectDir>/src/components/shared/shared.twig'),
      )
      .replaceAll(toPosixPath(projectDir), '<projectDir>')
      .replaceAll(
        /"position":\{"start":\d+,"end":\d+\}/g,
        '"position":{"start":0,"end":0}',
      );

    expect(normalizedCode).toMatchInlineSnapshot(`
      "
                import { templateId as __emulsifyDependencyTemplateId0, templateParams as __emulsifyDependencyTemplateParams0 } from "virtual:emulsify-twig-dep:%3CprojectDir%3E%2Fsrc%2Fcomponents%2Fshared%2Fshared.twig";
                import { factory } from 'twig';
                import { registerTwigExtensions } from '@emulsify/core/extensions/twig';
      	import { installProjectTwigExtensions } from 'virtual:emulsify-twig-extension-installers';
                import { createTwigIncludeFunction } from '@emulsify/core/storybook/twig/include-function';
                import { createTwigSourceFunction } from '@emulsify/core/storybook/twig/source-function';

                const Twig = factory();
                registerTwigExtensions(Twig);
      	installProjectTwigExtensions(Twig);
                Twig.extend((TwigCore) => {
                  TwigCore.Templates.registerLoader(
                    'emulsify',
                    (location, params = {}) => {
                      const templateName = params.path || params.id || location;
                      throw new TwigCore.Error(
                        'Unable to find template ' + templateName + '.',
                      );
                    },
                  );
                });

                
                    const __emulsifyDependency0 = Twig.twig({ ...__emulsifyDependencyTemplateParams0, id: __emulsifyDependencyTemplateId0 });
                    __emulsifyDependency0.method = 'emulsify';
                  
                const __emulsifyTemplate = Twig.twig({"allowInlineIncludes":true,"data":[{"type":"logic","token":{"type":"Twig.logic.type.include","only":false,"ignoreMissing":false,"stack":[{"type":"Twig.expression.type.string","value":"/src/components::shared/shared.twig"}],"position":{"start":0,"end":0}},"position":{"start":0,"end":0}}],"namespaces":{"components":"<projectDir>/src/components"},"precompiled":true,"rethrow":true,"id":"/src/components::parent/parent.twig"});
                __emulsifyTemplate.method = 'emulsify';
                const __emulsifyIncludeTemplates = new Map();
                const __emulsifySourceTemplates = new Map();
                __emulsifyIncludeTemplates.set("<projectDir>/src/components/shared/shared.twig", (context = {}) => __emulsifyDependency0.render(context));
      __emulsifyIncludeTemplates.set("/src/components::shared/shared.twig", (context = {}) => __emulsifyDependency0.render(context));
                
                const __emulsifyResolveInclude = (templateName) =>
                  __emulsifyIncludeTemplates.get(templateName);
                const __emulsifyResolveSource = (templateName) =>
                  __emulsifySourceTemplates.get(templateName);
                Twig.extendFunction('include', createTwigIncludeFunction(__emulsifyResolveInclude));
                Twig.extendFunction('source', createTwigSourceFunction(__emulsifyResolveSource));

                export default (context = {}) => {
                  try {
                    return __emulsifyTemplate.render(context);
                  } catch (error) {
                    return "An error occurred whilst rendering <projectDir>/src/components/parent/parent.twig: " + error.toString();
                  }
                };
              "
    `);
  });

  it('imports dependency template params from shared virtual modules', async () => {
    projectDir = makeTempProject();
    const parentFile = join(projectDir, 'src/components/parent/parent.twig');
    const sharedFile = join(projectDir, 'src/components/shared/shared.twig');
    fs.mkdirSync(join(projectDir, 'src/components/parent'), {
      recursive: true,
    });
    fs.mkdirSync(join(projectDir, 'src/components/shared'), {
      recursive: true,
    });
    fs.writeFileSync(parentFile, twigInclude(sharedFile));
    fs.writeFileSync(sharedFile, '<span>{{ label }}</span>');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, parentFile);
    const [dependencyImportId] = dependencyImportIds(transformed.code);
    const resolvedDependencyId = twigPlugin.resolveId(dependencyImportId);
    const dependencyModuleSource = await twigPlugin.load.call(
      { addWatchFile: jest.fn() },
      resolvedDependencyId,
    );

    expect(dependencyImportId).toMatch(/^virtual:emulsify-twig-dep:/);
    expect(transformed.code).toContain('templateParams as');
    expect(transformed.code).not.toContain('<span>');
    expect(dependencyModuleSource).toContain('export const templateParams =');
    expect(dependencyModuleSource).toContain('<span>');
  });

  it('emits isolated per-module Twig factories without runtime registry patches', async () => {
    projectDir = makeTempProject();
    const cardFile = join(projectDir, 'src/components/card/card.twig');
    fs.mkdirSync(join(projectDir, 'src/components/card'), {
      recursive: true,
    });
    fs.writeFileSync(cardFile, '<article>{{ title }}</article>');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, cardFile);

    expect(transformed.code).toMatch(/import \{ factory \} from 'twig';/);
    expect(transformed.code).toMatch(
      /import \{ registerTwigExtensions \} from '@emulsify\/core\/extensions\/twig';/,
    );
    expect(transformed.code).toMatch(
      /import \{ installProjectTwigExtensions \} from 'virtual:emulsify-twig-extension-installers';/,
    );
    expect(transformed.code).toMatch(
      /import \{ createTwigIncludeFunction \} from '@emulsify\/core\/storybook\/twig\/include-function';/,
    );
    expect(transformed.code).toMatch(
      /import \{ createTwigSourceFunction \} from '@emulsify\/core\/storybook\/twig\/source-function';/,
    );
    expect(transformed.code).toContain('const Twig = factory();');
    expect(transformed.code).toContain('registerTwigExtensions(Twig);');
    expect(transformed.code).toContain('installProjectTwigExtensions(Twig);');
    expect(transformed.code).toMatch(/Twig\.extendFunction\('source'/);
    expect(transformed.code).toMatch(/Twig\.extendFunction\('include'/);
    expect(transformed.code).toContain('const __emulsifyTemplate = Twig.twig(');
    expect(transformed.code).not.toContain('__emulsifyTwigTemplateStore');
    expect(transformed.code).not.toContain('__emulsifyTwigPatchTemplateLoad');
    expect(transformed.code).not.toContain('globalThis');
  });

  it('compiles and renders configured Drupal filters and links', async () => {
    projectDir = makeTempProject();
    const cardFile = join(projectDir, 'src/components/card/card.twig');
    fs.mkdirSync(join(projectDir, 'src/components/card'), {
      recursive: true,
    });
    fs.writeFileSync(
      cardFile,
      '<article>{{ title|clean_id }}{{ link(title, url, attributes) }}</article>',
    );

    const twigPlugin = makeTwigModulePlugin(
      makeEnv(projectDir, {
        projectConfig: {
          storybook: {
            registerDrupalTwigFilters: true,
          },
        },
      }),
    );
    const transformed = await transformTwigModule(twigPlugin, cardFile);
    const runtimeTwig = {
      factory: () => Twig.factory(),
      installProjectTwigExtensions: twigDrupalFilters,
    };
    const output = renderGeneratedTwigModule(
      transformed.code,
      {
        title: 'Hello World!',
        url: '/read-more',
        attributes: {
          class: ['button', 'button--primary'],
          hidden: false,
          _keys: ['class', 'hidden'],
        },
      },
      runtimeTwig,
    );

    expect(output).toBe(
      '<article>hello-world<a href="/read-more" class="button button--primary">Hello World!</a></article>',
    );
  });

  it('renders updated context through the same generated module instance', async () => {
    projectDir = makeTempProject();
    const cardFile = join(projectDir, 'src/components/card/card.twig');
    fs.mkdirSync(join(projectDir, 'src/components/card'), {
      recursive: true,
    });
    fs.writeFileSync(
      cardFile,
      '<article data-align="{{ align }}">{{ title }}</article>',
    );

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, cardFile);
    const render = createGeneratedTwigModuleRender(transformed.code);

    expect(render({ title: 'First', align: 'left' })).toContain(
      '<article data-align="left">First</article>',
    );
    expect(render({ title: 'Second', align: 'center' })).toContain(
      '<article data-align="center">Second</article>',
    );
  });

  it('renders source() asset references through generated modules', async () => {
    projectDir = makeTempProject();
    const iconFile = join(projectDir, 'src/components/icon/icon.twig');
    fs.mkdirSync(join(projectDir, 'src/components/icon'), {
      recursive: true,
    });
    fs.writeFileSync(iconFile, '{{ source("@assets/icons/refresh.svg") }}');
    setVirtualTwigAssetSources(
      {
        '/assets/icons/refresh.svg':
          '<svg data-icon="refresh" viewBox="0 0 24 24"></svg>',
      },
      ['/assets/'],
    );

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, iconFile);
    const output = renderGeneratedTwigModule(transformed.code);

    expect(output).toContain('data-icon="refresh"');
    expect(output).not.toContain(
      'Template "@assets/icons/refresh.svg" is not defined',
    );
  });

  it('renders static source() template references through generated modules', async () => {
    projectDir = makeTempProject();
    const previewFile = join(projectDir, 'src/components/preview/preview.twig');
    const codeFile = join(projectDir, 'src/components/code/code.twig');
    fs.mkdirSync(join(projectDir, 'src/components/preview'), {
      recursive: true,
    });
    fs.mkdirSync(join(projectDir, 'src/components/code'), {
      recursive: true,
    });
    fs.writeFileSync(previewFile, '{{ source("@components/code/code.twig") }}');
    fs.writeFileSync(codeFile, '<button>{{ text }}</button>');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, previewFile);
    const output = renderGeneratedTwigModule(transformed.code);

    expect(output).toContain('<button>{{ text }}</button>');
  });

  it('renders project-namespace include() function calls through generated modules', async () => {
    projectDir = makeTempProject();
    const actionsGridFile = join(
      projectDir,
      'src/components/actions-grid/actions-grid.twig',
    );
    const headingFile = join(
      projectDir,
      'src/components/ui/heading/heading.twig',
    );
    fs.mkdirSync(join(projectDir, 'src/components/actions-grid'), {
      recursive: true,
    });
    fs.mkdirSync(join(projectDir, 'src/components/ui/heading'), {
      recursive: true,
    });
    fs.writeFileSync(headingFile, '<h2>{{ heading }}</h2>');
    fs.writeFileSync(
      actionsGridFile,
      [
        '<section>',
        '  {{ include("project:heading", {',
        '    heading: actions_grid_title',
        '  }, with_context: false) }}',
        '</section>',
      ].join('\n'),
    );

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const actionsGrid = await transformTwigModule(twigPlugin, actionsGridFile);

    const output = renderGeneratedTwigModule(actionsGrid.code, {
      actions_grid_title: 'Actions Grid Title',
    });

    expect(output).toContain('<h2>Actions Grid Title</h2>');
    expect(output).not.toContain('include function does not exist');
  });

  it('renders project-namespace tag includes from grouped component folders', async () => {
    projectDir = makeTempProject();
    const cardFile = join(projectDir, 'src/components/ui/card/card.twig');
    const buttonFile = join(projectDir, 'src/components/ui/button/button.twig');
    fs.mkdirSync(join(projectDir, 'src/components/ui/card'), {
      recursive: true,
    });
    fs.mkdirSync(join(projectDir, 'src/components/ui/button'), {
      recursive: true,
    });
    fs.writeFileSync(buttonFile, '<button>{{ label }}</button>');
    fs.writeFileSync(cardFile, '{% include "project:button" %}');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, cardFile);
    const output = renderGeneratedTwigModule(transformed.code, {
      label: 'Read more',
    });

    expect(transformed.code).not.toContain(
      'An error occurred whilst compiling',
    );
    expect(output).toContain('<button>Read more</button>');
  });

  it('renders @components tag includes from grouped component folders', async () => {
    projectDir = makeTempProject();
    const cardFile = join(projectDir, 'src/components/ui/card/card.twig');
    const buttonFile = join(projectDir, 'src/components/ui/button/button.twig');
    fs.mkdirSync(join(projectDir, 'src/components/ui/card'), {
      recursive: true,
    });
    fs.mkdirSync(join(projectDir, 'src/components/ui/button'), {
      recursive: true,
    });
    fs.writeFileSync(buttonFile, '<button>{{ label }}</button>');
    fs.writeFileSync(cardFile, twigInclude('@components/button/button.twig'));

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, cardFile);
    const output = renderGeneratedTwigModule(transformed.code, {
      label: 'Read more',
    });

    expect(transformed.code).not.toContain(
      'An error occurred whilst compiling',
    );
    expect(output).toContain('<button>Read more</button>');
  });

  it.each([
    {
      componentName: 'heading',
      description: 'directly under the component root',
      pathParts: ['heading'],
    },
    {
      componentName: 'heading',
      description: 'under one grouping directory',
      pathParts: ['typography', 'heading'],
    },
    {
      componentName: 'headings',
      description: 'under multiple grouping directories',
      pathParts: ['atoms', 'text', 'headings'],
    },
  ])(
    'resolves project-scoped components $description',
    async ({ componentName, pathParts }) => {
      projectDir = makeTempProject();
      const cardFile = join(projectDir, 'src/components/card/card.twig');
      const headingDir = join(projectDir, 'src/components', ...pathParts);
      fs.mkdirSync(join(projectDir, 'src/components/card'), {
        recursive: true,
      });
      fs.mkdirSync(headingDir, { recursive: true });
      fs.writeFileSync(
        join(headingDir, `${componentName}.twig`),
        '<h2>{{ title }}</h2>',
      );
      fs.writeFileSync(cardFile, `{% include "test_theme:${componentName}" %}`);

      const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
      const transformed = await transformTwigModule(twigPlugin, cardFile);
      const output = renderGeneratedTwigModule(transformed.code, {
        title: 'Nested heading',
      });

      expect(transformed.code).toContain(
        `__emulsifyIncludeTemplates.set("test_theme:${componentName}"`,
      );
      expect(output).toContain('<h2>Nested heading</h2>');
      expect(output).not.toContain('Unable to find template file');
      expect(output).not.toContain('fs.statSync is not a function');
    },
  );

  it.each([
    {
      dependencyName: 'heading',
      dependencySource: '<h2>Included</h2>',
      expected: '<h2>Included</h2>',
      source: '{% include "test_theme:heading" %}',
      tag: 'include',
    },
    {
      dependencyName: 'macros',
      dependencySource:
        '{% macro badge(text) %}<span>{{ text }}</span>{% endmacro %}',
      expected: '<span>Imported</span>',
      source:
        '{% import "test_theme:macros" as components %}{{ components.badge("Imported") }}',
      tag: 'import',
    },
    {
      dependencyName: 'frame',
      dependencySource: '<section>{% block content %}{% endblock %}</section>',
      expected: '<section>Embedded</section>',
      source:
        '{% embed "test_theme:frame" %}{% block content %}Embedded{% endblock %}{% endembed %}',
      tag: 'embed',
    },
    {
      dependencyName: 'shell',
      dependencySource: '<main>{% block content %}{% endblock %}</main>',
      expected: '<main>Extended</main>',
      source:
        '{% extends "test_theme:shell" %}{% block content %}Extended{% endblock %}',
      tag: 'extends',
    },
    {
      dependencyName: 'macros',
      dependencySource:
        '{% macro badge(text) %}<span>{{ text }}</span>{% endmacro %}',
      expected: '<span>From</span>',
      source: '{% from "test_theme:macros" import badge %}{{ badge("From") }}',
      tag: 'from',
    },
  ])(
    'resolves nested project-scoped $tag references',
    async ({ dependencyName, dependencySource, expected, source }) => {
      projectDir = makeTempProject();
      const cardDir = join(projectDir, 'src/components/card');
      const dependencyDir = join(
        projectDir,
        'src/components/atoms/text',
        dependencyName,
      );
      const cardFile = join(cardDir, 'card.twig');
      fs.mkdirSync(cardDir, { recursive: true });
      fs.mkdirSync(dependencyDir, { recursive: true });
      fs.writeFileSync(
        join(dependencyDir, `${dependencyName}.twig`),
        dependencySource,
      );
      fs.writeFileSync(cardFile, source);

      const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
      const transformed = await transformTwigModule(twigPlugin, cardFile);
      const output = renderGeneratedTwigModule(transformed.code);

      expect(output).toContain(expected);
      expect(output).not.toContain('Unable to find template file');
      expect(output).not.toContain('fs.statSync is not a function');
    },
  );

  it('preserves exact component namespace precedence for nested templates', async () => {
    projectDir = makeTempProject();
    const cardDir = join(projectDir, 'src/components/card');
    const exactDir = join(projectDir, 'src/components/atoms/text/headings');
    const duplicateDir = join(projectDir, 'src/components/molecules/headings');
    const cardFile = join(cardDir, 'card.twig');
    fs.mkdirSync(cardDir, { recursive: true });
    fs.mkdirSync(exactDir, { recursive: true });
    fs.mkdirSync(duplicateDir, { recursive: true });
    fs.writeFileSync(join(exactDir, 'heading.twig'), '<h2>Exact heading</h2>');
    fs.writeFileSync(
      join(duplicateDir, 'heading.twig'),
      '<h2>Duplicate heading</h2>',
    );
    fs.writeFileSync(
      cardFile,
      '{% include "@components/atoms/text/headings/heading.twig" %}',
    );

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, cardFile);
    const output = renderGeneratedTwigModule(transformed.code);

    expect(output).toContain('<h2>Exact heading</h2>');
    expect(output).not.toContain('Duplicate heading');
  });

  it('resolves duplicate project-scoped component names deterministically', async () => {
    projectDir = makeTempProject();
    const cardDir = join(projectDir, 'src/components/card');
    const alphaDir = join(projectDir, 'src/components/alpha/heading');
    const betaDir = join(projectDir, 'src/components/beta/heading');
    const deeperDir = join(projectDir, 'src/components/aardvark/text/heading');
    const cardFile = join(cardDir, 'card.twig');
    fs.mkdirSync(cardDir, { recursive: true });
    fs.mkdirSync(betaDir, { recursive: true });
    fs.mkdirSync(deeperDir, { recursive: true });
    fs.mkdirSync(alphaDir, { recursive: true });
    fs.writeFileSync(join(betaDir, 'heading.twig'), '<h2>Beta</h2>');
    fs.writeFileSync(join(deeperDir, 'heading.twig'), '<h2>Deeper</h2>');
    fs.writeFileSync(join(alphaDir, 'heading.twig'), '<h2>Alpha</h2>');
    fs.writeFileSync(cardFile, '{% include "test_theme:heading" %}');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, cardFile);
    const output = renderGeneratedTwigModule(transformed.code);

    expect(output).toContain('<h2>Alpha</h2>');
    expect(output).not.toContain('<h2>Beta</h2>');
    expect(output).not.toContain('<h2>Deeper</h2>');
  });

  it.each(['test_theme:heading', '@components/heading'])(
    'selects deep duplicate %s by breadth-first and code-point directory order',
    async (reference) => {
      projectDir = makeTempProject();
      const cardFile = join(projectDir, 'src/components/card/card.twig');
      const selectedFile = join(
        projectDir,
        'src/components/Z-upper/text/heading/heading.twig',
      );
      const alternatives = [
        ['a-lower/text/heading', 'Lowercase group'],
        ['A-earlier/deeper/text/heading', 'Deeper earlier group'],
        ['Z-upper/text/heading', 'Selected uppercase group'],
      ];
      fs.mkdirSync(join(projectDir, 'src/components/card'), {
        recursive: true,
      });
      for (const [directory, label] of alternatives) {
        const componentDir = join(projectDir, 'src/components', directory);
        fs.mkdirSync(componentDir, { recursive: true });
        fs.writeFileSync(
          join(componentDir, 'heading.twig'),
          `<h2>${label}</h2>`,
        );
      }
      fs.writeFileSync(cardFile, twigInclude(reference));

      const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
      const transformed = await transformTwigModule(twigPlugin, cardFile);

      expect(renderGeneratedTwigModule(transformed.code)).toBe(
        '<h2>Selected uppercase group</h2>',
      );
      expect(dependencyImportIds(transformed.code)).toEqual([
        `virtual:emulsify-twig-dep:${encodeURIComponent(selectedFile)}`,
      ]);
    },
  );

  it('prefers a grouped sibling Twig file over HTML and named-directory candidates', async () => {
    projectDir = makeTempProject();
    const cardFile = join(projectDir, 'src/components/card/card.twig');
    const groupDir = join(projectDir, 'src/components/atoms/text');
    const selectedFile = join(groupDir, 'heading.twig');
    fs.mkdirSync(join(projectDir, 'src/components/card'), { recursive: true });
    fs.mkdirSync(join(groupDir, 'heading'), { recursive: true });
    fs.writeFileSync(join(groupDir, 'heading/heading.twig'), '<h2>Named</h2>');
    fs.writeFileSync(join(groupDir, 'heading.html.twig'), '<h2>HTML</h2>');
    fs.writeFileSync(selectedFile, '<h2>Sibling</h2>');
    fs.writeFileSync(cardFile, twigInclude('test_theme:heading'));

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, cardFile);

    expect(renderGeneratedTwigModule(transformed.code)).toBe(
      '<h2>Sibling</h2>',
    );
    expect(dependencyImportIds(transformed.code)).toEqual([
      `virtual:emulsify-twig-dep:${encodeURIComponent(selectedFile)}`,
    ]);
  });

  it('does not fall back from a configured non-component namespace to grouped components', async () => {
    projectDir = makeTempProject();
    const cardFile = join(projectDir, 'src/components/card/card.twig');
    const headingDir = join(projectDir, 'src/components/atoms/text/heading');
    fs.mkdirSync(join(projectDir, 'src/components/card'), { recursive: true });
    fs.mkdirSync(join(projectDir, 'src/layout'), { recursive: true });
    fs.mkdirSync(headingDir, { recursive: true });
    fs.writeFileSync(
      join(headingDir, 'heading.twig'),
      '<h2>Wrong namespace</h2>',
    );
    fs.writeFileSync(cardFile, twigInclude('@layout/heading'));

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, cardFile);
    const output = renderGeneratedTwigModule(transformed.code);

    expect(output).toContain('Unable to find template');
    expect(output).not.toContain('Wrong namespace');
    expect(dependencyImportIds(transformed.code)).toEqual([]);
  });

  it('retargets a cached grouped include after HMR adds a higher-precedence duplicate', async () => {
    projectDir = makeTempProject();
    const cardFile = join(projectDir, 'src/components/card/card.twig');
    const originalDir = join(projectDir, 'src/components/beta/text/heading');
    const preferredDir = join(projectDir, 'src/components/alpha/text/heading');
    const preferredFile = join(preferredDir, 'heading.twig');
    fs.mkdirSync(join(projectDir, 'src/components/card'), { recursive: true });
    fs.mkdirSync(originalDir, { recursive: true });
    fs.writeFileSync(join(originalDir, 'heading.twig'), '<h2>Original</h2>');
    fs.writeFileSync(cardFile, twigInclude('test_theme:heading'));

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const initial = await transformTwigModule(twigPlugin, cardFile);
    expect(renderGeneratedTwigModule(initial.code)).toBe('<h2>Original</h2>');

    fs.mkdirSync(preferredDir, { recursive: true });
    fs.writeFileSync(preferredFile, '<h2>Preferred after HMR</h2>');
    const importerModule = { id: 'card-template' };
    const environment = {
      moduleGraph: {
        getModulesByFile: jest.fn((filePath) =>
          filePath === toPosixPath(cardFile) ? [importerModule] : [],
        ),
        invalidateModule: jest.fn(),
      },
    };

    const updatedModules = hotUpdate(twigPlugin, {
      file: preferredFile,
      type: 'create',
      environment,
    });
    const updated = await transformTwigModule(twigPlugin, cardFile);

    expect(updatedModules).toContain(importerModule);
    expect(environment.moduleGraph.invalidateModule).toHaveBeenCalledWith(
      importerModule,
    );
    expect(renderGeneratedTwigModule(updated.code)).toBe(
      '<h2>Preferred after HMR</h2>',
    );
    expect(dependencyImportIds(updated.code)).toEqual([
      `virtual:emulsify-twig-dep:${encodeURIComponent(preferredFile)}`,
    ]);
  });

  it('resolves nested transitive project-scoped dependencies', async () => {
    projectDir = makeTempProject();
    const pageDir = join(projectDir, 'src/components/page');
    const cardDir = join(projectDir, 'src/components/molecules/cards/card');
    const headingDir = join(projectDir, 'src/components/atoms/text/heading');
    const pageFile = join(pageDir, 'page.twig');
    fs.mkdirSync(pageDir, { recursive: true });
    fs.mkdirSync(cardDir, { recursive: true });
    fs.mkdirSync(headingDir, { recursive: true });
    fs.writeFileSync(join(headingDir, 'heading.twig'), '<h2>{{ title }}</h2>');
    fs.writeFileSync(
      join(cardDir, 'card.twig'),
      '<article>{% include "test_theme:heading" %}</article>',
    );
    fs.writeFileSync(pageFile, '{% include "test_theme:card" %}');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, pageFile);
    const output = renderGeneratedTwigModule(transformed.code, {
      title: 'Transitive heading',
    });

    expect(output).toContain('<article><h2>Transitive heading</h2></article>');
  });

  it('skips unreadable grouped component directories', async () => {
    projectDir = makeTempProject();
    const cardDir = join(projectDir, 'src/components/card');
    const privateDir = join(projectDir, 'src/components/atoms/private');
    const headingDir = join(projectDir, 'src/components/atoms/public/heading');
    const cardFile = join(cardDir, 'card.twig');
    fs.mkdirSync(cardDir, { recursive: true });
    fs.mkdirSync(privateDir, { recursive: true });
    fs.mkdirSync(headingDir, { recursive: true });
    fs.writeFileSync(join(headingDir, 'heading.twig'), '<h2>Public</h2>');
    fs.writeFileSync(cardFile, '{% include "test_theme:heading" %}');
    const realReaddirSync = fs.readdirSync.bind(fs);
    jest.spyOn(fs, 'readdirSync').mockImplementation((directory, options) => {
      if (directory === privateDir) {
        throw new Error('EACCES');
      }
      return realReaddirSync(directory, options);
    });

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, cardFile);

    expect(renderGeneratedTwigModule(transformed.code)).toContain(
      '<h2>Public</h2>',
    );
  });

  it('does not resolve project-scoped traversal outside the component root', async () => {
    projectDir = makeTempProject();
    const cardDir = join(projectDir, 'src/components/card');
    const outsideDir = join(projectDir, 'src/outside/heading');
    const cardFile = join(cardDir, 'card.twig');
    fs.mkdirSync(cardDir, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.writeFileSync(join(outsideDir, 'heading.twig'), '<h2>Outside root</h2>');
    fs.writeFileSync(
      cardFile,
      '{% include "test_theme:../../outside/heading" %}',
    );

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, cardFile);
    const output = renderGeneratedTwigModule(transformed.code);

    expect(output).not.toContain('Outside root');
    expect(output).toContain('Unable to find template');
    expect(output).not.toContain('fs.statSync is not a function');
  });

  it('keeps unresolved static templates away from the Twig.js fs loader', async () => {
    projectDir = makeTempProject();
    const cardDir = join(projectDir, 'src/components/card');
    const cardFile = join(cardDir, 'card.twig');
    fs.mkdirSync(cardDir, { recursive: true });
    fs.writeFileSync(cardFile, '{% include "test_theme:missing" %}');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, cardFile);
    const runtimeTwig = Twig.factory();
    let fsLoaderUsed = false;
    runtimeTwig.extend((TwigCore) => {
      TwigCore.Templates.registerLoader('fs', async () => {
        fsLoaderUsed = true;
        throw new Error('fs loader used');
      });
    });

    const output = renderGeneratedTwigModule(transformed.code, {}, runtimeTwig);

    expect(fsLoaderUsed).toBe(false);
    expect(output).toContain('Unable to find template test_theme:missing');
    expect(output).not.toContain('fs.statSync is not a function');
  });

  it('invalidates nested component traversal when HMR adds a directory', async () => {
    projectDir = makeTempProject();
    const cardDir = join(projectDir, 'src/components/card');
    const headingDir = join(projectDir, 'src/components/atoms/text/heading');
    const cardFile = join(cardDir, 'card.twig');
    const headingFile = join(headingDir, 'heading.twig');
    fs.mkdirSync(cardDir, { recursive: true });
    fs.writeFileSync(cardFile, '{% include "test_theme:heading" %}');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const initial = await transformTwigModule(twigPlugin, cardFile);
    expect(renderGeneratedTwigModule(initial.code)).toContain(
      'Unable to find template',
    );

    fs.mkdirSync(headingDir, { recursive: true });
    fs.writeFileSync(headingFile, '<h2>Added by HMR</h2>');
    const importerModule = { id: 'card-template' };
    const environment = {
      moduleGraph: {
        getModulesByFile: jest.fn((filePath) =>
          filePath === toPosixPath(cardFile) ? [importerModule] : [],
        ),
        invalidateModule: jest.fn(),
      },
    };

    const groupRootScan = jest.spyOn(fs, 'readdirSync');
    const updatedModules = hotUpdate(twigPlugin, {
      file: headingFile,
      type: 'create',
      environment,
    });
    const updated = await transformTwigModule(twigPlugin, cardFile);

    expect(environment.moduleGraph.invalidateModule).toHaveBeenCalledWith(
      importerModule,
    );
    expect(updatedModules).toContain(importerModule);
    expect(groupRootScan).toHaveBeenCalledWith(
      join(projectDir, 'src/components'),
      { withFileTypes: true },
    );
    expect(renderGeneratedTwigModule(updated.code)).toContain(
      '<h2>Added by HMR</h2>',
    );
  });

  it('invalidates nested component traversal when HMR removes a directory', async () => {
    projectDir = makeTempProject();
    const cardDir = join(projectDir, 'src/components/card');
    const headingDir = join(projectDir, 'src/components/atoms/text/heading');
    const cardFile = join(cardDir, 'card.twig');
    const headingFile = join(headingDir, 'heading.twig');
    fs.mkdirSync(cardDir, { recursive: true });
    fs.mkdirSync(headingDir, { recursive: true });
    fs.writeFileSync(headingFile, '<h2>Removed by HMR</h2>');
    fs.writeFileSync(cardFile, '{% include "test_theme:heading" %}');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const initial = await transformTwigModule(twigPlugin, cardFile);
    expect(renderGeneratedTwigModule(initial.code)).toContain(
      '<h2>Removed by HMR</h2>',
    );

    fs.rmSync(headingDir, { recursive: true, force: true });
    const importerModule = { id: 'card-template' };
    const environment = {
      moduleGraph: {
        getModulesByFile: jest.fn((filePath) =>
          filePath === toPosixPath(cardFile) ? [importerModule] : [],
        ),
        invalidateModule: jest.fn(),
      },
    };

    const groupRootScan = jest.spyOn(fs, 'readdirSync');
    const updatedModules = hotUpdate(twigPlugin, {
      file: headingFile,
      type: 'delete',
      environment,
    });
    const updated = await transformTwigModule(twigPlugin, cardFile);
    const output = renderGeneratedTwigModule(updated.code);

    expect(environment.moduleGraph.invalidateModule).toHaveBeenCalledWith(
      importerModule,
    );
    expect(updatedModules).toContain(importerModule);
    expect(groupRootScan).toHaveBeenCalledWith(
      join(projectDir, 'src/components'),
      { withFileTypes: true },
    );
    expect(output).not.toContain('Removed by HMR');
    expect(output).toContain('Unable to find template');
    expect(output).not.toContain('fs.statSync is not a function');
  });

  it('preserves runtime rethrow for precompiled templates', async () => {
    projectDir = makeTempProject();
    const cardFile = join(projectDir, 'src/components/card/card.twig');
    fs.mkdirSync(join(projectDir, 'src/components/card'), {
      recursive: true,
    });
    fs.writeFileSync(cardFile, '<article>{{ title|missing_filter }}</article>');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, cardFile);
    const output = renderGeneratedTwigModule(transformed.code, {
      title: 'Card',
    });

    expect(output).toContain('Unable to find filter missing_filter');
    expect(output).not.toContain('valueOf');
  });

  it('refreshes rendered output after HMR recompilation', async () => {
    projectDir = makeTempProject();
    const cardFile = join(projectDir, 'src/components/card/card.twig');
    fs.mkdirSync(join(projectDir, 'src/components/card'), {
      recursive: true,
    });
    fs.writeFileSync(cardFile, '<article>{{ title }}</article>');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const first = await transformTwigModule(twigPlugin, cardFile);
    const firstRender = createGeneratedTwigModuleRender(first.code);

    expect(firstRender({ title: 'Card' })).toContain('<article>Card</article>');

    fs.writeFileSync(cardFile, '<section>{{ title }}</section>');
    fs.utimesSync(
      cardFile,
      new Date(Date.now() + 1000),
      new Date(Date.now() + 1000),
    );
    hotUpdate(twigPlugin, { file: cardFile, environment: {} });

    const second = await transformTwigModule(twigPlugin, cardFile);
    const secondRender = createGeneratedTwigModuleRender(second.code);

    expect(secondRender({ title: 'Updated' })).toContain(
      '<section>Updated</section>',
    );
  });

  it('renders embed dependencies before Twig falls back to the fs loader', async () => {
    projectDir = makeTempProject();
    const accordionDir = join(projectDir, 'src/components/accordion');
    const layoutDir = join(projectDir, 'src/layout/container');
    const accordionFile = join(accordionDir, 'accordion.twig');
    const containerFile = join(layoutDir, 'container.twig');
    fs.mkdirSync(accordionDir, { recursive: true });
    fs.mkdirSync(layoutDir, { recursive: true });
    fs.writeFileSync(
      containerFile,
      '<section>{% block content %}{% endblock %}</section>',
    );
    fs.writeFileSync(
      accordionFile,
      [
        twigEmbed('@layout/container/container.twig'),
        '  {% block content %}Embedded{% endblock %}',
        '{% endembed %}',
      ].join('\n'),
    );

    const env = makeEnv(projectDir);
    const twigPlugin = makeTwigModulePlugin(env);
    const transformed = await transformTwigModule(twigPlugin, accordionFile);
    const runtimeTwig = Twig.factory();
    let fsLoaderUsed = false;

    runtimeTwig.extend((TwigCore) => {
      TwigCore.Templates.registerLoader('fs', () => {
        fsLoaderUsed = true;
        throw new Error('fs loader used');
      });
    });

    const render = createGeneratedTwigModuleRender(
      transformed.code,
      runtimeTwig,
    );

    expect(render()).toContain('<section>Embedded</section>');
    expect(fsLoaderUsed).toBe(false);
  });

  it('can transform a child Twig module before a parent includes it', async () => {
    projectDir = makeTempProject();
    const headingFile = join(projectDir, 'src/components/heading/heading.twig');
    const accordionFile = join(
      projectDir,
      'src/components/accordion/accordion.twig',
    );
    fs.mkdirSync(join(projectDir, 'src/components/heading'), {
      recursive: true,
    });
    fs.mkdirSync(join(projectDir, 'src/components/accordion'), {
      recursive: true,
    });
    fs.writeFileSync(headingFile, '<h2>{{ title }}</h2>');
    fs.writeFileSync(accordionFile, twigInclude(headingFile));

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const child = await transformTwigModule(twigPlugin, headingFile);
    const parent = await transformTwigModule(twigPlugin, accordionFile);

    expect(child.code).not.toContain('An error occurred whilst compiling');
    expect(parent.code).not.toContain('An error occurred whilst compiling');
    expect(parent.code).not.toContain(
      'There is already a template with the ID',
    );
    expect(
      renderGeneratedTwigModule(parent.code, { title: 'Included' }),
    ).toContain('<h2>Included</h2>');
  });

  it('normalizes Twig HMR paths to Vite module graph keys', async () => {
    projectDir = makeTempProject();
    // Exercise backslash input even on hosts whose native separator is a slash.
    const importer = join(projectDir, 'src/components', 'nested\\card.twig');
    const file = join(projectDir, 'src/components', 'nested\\heading.twig');
    fs.mkdirSync(dirname(importer), { recursive: true });
    fs.writeFileSync(importer, '<p>Card</p>');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    await transformTwigModule(twigPlugin, importer);

    const changedModule = { id: 'changed-template' };
    const importerModule = { id: 'importer-template' };
    const changedKey = toPosixPath(file);
    const importerKey = toPosixPath(importer);
    const modules = new Map([
      [changedKey, [changedModule]],
      [importerKey, [importerModule]],
    ]);
    const getModulesByFile = jest.fn((key) => modules.get(key));

    expect(
      hotUpdate(twigPlugin, {
        type: 'create',
        file,
        environment: { moduleGraph: { getModulesByFile } },
      }),
    ).toEqual([changedModule, importerModule]);
    expect(getModulesByFile.mock.calls).toEqual([[changedKey], [importerKey]]);
  });

  it('clears cached Twig compilations for changed templates and their importers', async () => {
    projectDir = makeTempProject();
    const parentFile = join(projectDir, 'src/components/parent/parent.twig');
    const sharedFile = join(projectDir, 'src/components/shared/shared.twig');
    fs.mkdirSync(join(projectDir, 'src/components/parent'), {
      recursive: true,
    });
    fs.mkdirSync(join(projectDir, 'src/components/shared'), {
      recursive: true,
    });
    fs.writeFileSync(parentFile, twigInclude(sharedFile));
    fs.writeFileSync(sharedFile, '<span>{{ label }}</span>');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const factorySpy = jest.spyOn(Twig, 'factory');
    await transformTwigModule(twigPlugin, parentFile);
    factorySpy.mockClear();

    const changedModule = { id: 'changed-template' };
    const importerModule = { id: 'importer-template' };
    const environment = {
      moduleGraph: {
        getModulesByFile: jest.fn((filePath) => {
          if (filePath === toPosixPath(sharedFile)) return [changedModule];
          if (filePath === toPosixPath(parentFile)) return [importerModule];
          return [];
        }),
        invalidateModule: jest.fn(),
      },
    };

    const updatedModules = hotUpdate(twigPlugin, {
      file: sharedFile,
      environment,
    });
    await transformTwigModule(twigPlugin, parentFile);

    expect(environment.moduleGraph.invalidateModule).toHaveBeenCalledWith(
      importerModule,
    );
    expect(updatedModules).toEqual(
      expect.arrayContaining([changedModule, importerModule]),
    );
    expect(factorySpy).toHaveBeenCalledTimes(2);
  });

  it('invalidates shared dependency modules and all importers during HMR', async () => {
    projectDir = makeTempProject();
    const firstFile = join(projectDir, 'src/components/first/first.twig');
    const secondFile = join(projectDir, 'src/components/second/second.twig');
    const sharedFile = join(projectDir, 'src/components/shared/shared.twig');
    fs.mkdirSync(join(projectDir, 'src/components/first'), {
      recursive: true,
    });
    fs.mkdirSync(join(projectDir, 'src/components/second'), {
      recursive: true,
    });
    fs.mkdirSync(join(projectDir, 'src/components/shared'), {
      recursive: true,
    });
    fs.writeFileSync(firstFile, twigInclude(sharedFile));
    fs.writeFileSync(secondFile, twigInclude(sharedFile));
    fs.writeFileSync(sharedFile, '<span>{{ label }}</span>');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const first = await transformTwigModule(twigPlugin, firstFile);
    const second = await transformTwigModule(twigPlugin, secondFile);

    expect(renderGeneratedTwigModule(first.code, { label: 'First' })).toContain(
      '<span>First</span>',
    );
    expect(
      renderGeneratedTwigModule(second.code, { label: 'Second' }),
    ).toContain('<span>Second</span>');

    fs.writeFileSync(sharedFile, '<strong>{{ label }}</strong>');
    fs.utimesSync(
      sharedFile,
      new Date(Date.now() + 1000),
      new Date(Date.now() + 1000),
    );

    const changedModule = { id: 'changed-template' };
    const firstModule = { id: 'first-importer' };
    const secondModule = { id: 'second-importer' };
    const dependencyModule = { id: 'virtual-dependency' };
    const environment = {
      moduleGraph: {
        getModuleById: jest.fn(() => dependencyModule),
        getModulesByFile: jest.fn((filePath) => {
          if (filePath === toPosixPath(sharedFile)) return [changedModule];
          if (filePath === toPosixPath(firstFile)) return [firstModule];
          if (filePath === toPosixPath(secondFile)) return [secondModule];
          return [];
        }),
        invalidateModule: jest.fn(),
      },
    };

    const updatedModules = hotUpdate(twigPlugin, {
      file: sharedFile,
      environment,
    });
    const updatedFirst = await transformTwigModule(twigPlugin, firstFile);
    const updatedSecond = await transformTwigModule(twigPlugin, secondFile);

    expect(environment.moduleGraph.invalidateModule).toHaveBeenCalledWith(
      dependencyModule,
    );
    expect(environment.moduleGraph.invalidateModule).toHaveBeenCalledWith(
      firstModule,
    );
    expect(environment.moduleGraph.invalidateModule).toHaveBeenCalledWith(
      secondModule,
    );
    expect(updatedModules).toEqual(
      expect.arrayContaining([
        changedModule,
        dependencyModule,
        firstModule,
        secondModule,
      ]),
    );
    expect(
      renderGeneratedTwigModule(updatedFirst.code, { label: 'First' }),
    ).toContain('<strong>First</strong>');
    expect(
      renderGeneratedTwigModule(updatedSecond.code, { label: 'Second' }),
    ).toContain('<strong>Second</strong>');
  });

  it('releases deleted dependency importer entries after unlink', async () => {
    projectDir = makeTempProject();
    const parentFile = join(projectDir, 'src/components/parent/parent.twig');
    const sharedFile = join(projectDir, 'src/components/shared/shared.twig');
    const unrelatedFile = join(
      projectDir,
      'src/components/unrelated/unrelated.twig',
    );
    fs.mkdirSync(join(projectDir, 'src/components/parent'), {
      recursive: true,
    });
    fs.mkdirSync(join(projectDir, 'src/components/shared'), {
      recursive: true,
    });
    fs.mkdirSync(join(projectDir, 'src/components/unrelated'), {
      recursive: true,
    });
    fs.writeFileSync(parentFile, twigInclude(sharedFile));
    fs.writeFileSync(sharedFile, '<span>{{ label }}</span>');
    fs.writeFileSync(unrelatedFile, '<article>{{ title }}</article>');

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    await transformTwigModule(twigPlugin, parentFile);
    fs.unlinkSync(sharedFile);

    const deletedModule = { id: 'deleted-template' };
    const importerModule = { id: 'importer-template' };
    const unlinkEnvironment = {
      moduleGraph: {
        getModulesByFile: jest.fn((filePath) => {
          if (filePath === toPosixPath(sharedFile)) return [deletedModule];
          if (filePath === toPosixPath(parentFile)) return [importerModule];
          return [];
        }),
        invalidateModule: jest.fn(),
      },
    };

    const updatedModules = hotUpdate(twigPlugin, {
      file: sharedFile,
      type: 'delete',
      environment: unlinkEnvironment,
    });
    await transformTwigModule(twigPlugin, unrelatedFile);

    const staleEnvironment = {
      moduleGraph: {
        getModulesByFile: jest.fn(),
        invalidateModule: jest.fn(),
      },
    };

    expect(unlinkEnvironment.moduleGraph.invalidateModule).toHaveBeenCalledWith(
      importerModule,
    );
    expect(updatedModules).toEqual(
      expect.arrayContaining([deletedModule, importerModule]),
    );
    expect(
      hotUpdate(twigPlugin, {
        file: sharedFile,
        environment: staleEnvironment,
      }),
    ).toBeUndefined();
    expect(
      staleEnvironment.moduleGraph.getModulesByFile,
    ).not.toHaveBeenCalled();
    expect(
      staleEnvironment.moduleGraph.invalidateModule,
    ).not.toHaveBeenCalled();
  });

  it('uses independent Twig instances when stories share an included template', async () => {
    projectDir = makeTempProject();
    const firstFile = join(projectDir, 'src/components/first/first.twig');
    const secondFile = join(projectDir, 'src/components/second/second.twig');
    const sharedFile = join(projectDir, 'src/components/shared/shared.twig');
    fs.mkdirSync(join(projectDir, 'src/components/first'), {
      recursive: true,
    });
    fs.mkdirSync(join(projectDir, 'src/components/second'), {
      recursive: true,
    });
    fs.mkdirSync(join(projectDir, 'src/components/shared'), {
      recursive: true,
    });
    fs.writeFileSync(sharedFile, '<span>{{ label }}</span>');
    fs.writeFileSync(firstFile, twigInclude(sharedFile));
    fs.writeFileSync(secondFile, twigInclude(sharedFile));

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const first = await transformTwigModule(twigPlugin, firstFile);
    const second = await transformTwigModule(twigPlugin, secondFile);
    const [firstDependencyId] = dependencyImportIds(first.code);
    const [secondDependencyId] = dependencyImportIds(second.code);
    const runtimeInstances = [];
    /**
     * Return a fresh Twig runtime for each generated module evaluation.
     *
     * @returns {object} Isolated Twig.js runtime instance.
     */
    const runtimeFactory = () => {
      const runtimeTwig = Twig.factory();
      runtimeInstances.push(runtimeTwig);
      return runtimeTwig;
    };
    const firstRender = createGeneratedTwigModuleRender(
      first.code,
      runtimeFactory,
    );
    const secondRender = createGeneratedTwigModuleRender(
      second.code,
      runtimeFactory,
    );

    expect(firstRender({ label: 'First' })).toContain('<span>First</span>');
    expect(secondRender({ label: 'Second' })).toContain('<span>Second</span>');
    expect(firstRender({ label: 'First again' })).toContain(
      '<span>First again</span>',
    );
    expect(firstDependencyId).toBe(secondDependencyId);
    expect(runtimeInstances).toHaveLength(2);
    expect(runtimeInstances[0]).not.toBe(runtimeInstances[1]);
  });

  it('renders nested include and embed dependencies through namespaces', async () => {
    projectDir = makeTempProject();
    const accordionDir = join(projectDir, 'src/components/accordion');
    const headingDir = join(projectDir, 'src/components/heading');
    const layoutDir = join(projectDir, 'src/layout/container');
    const accordionFile = join(accordionDir, 'accordion.twig');
    fs.mkdirSync(accordionDir, { recursive: true });
    fs.mkdirSync(headingDir, { recursive: true });
    fs.mkdirSync(layoutDir, { recursive: true });
    fs.writeFileSync(join(headingDir, 'heading.twig'), '<h2>{{ title }}</h2>');
    fs.writeFileSync(
      join(layoutDir, 'container.twig'),
      '<section class="container">{% block content %}{% endblock %}</section>',
    );
    fs.writeFileSync(join(accordionDir, '_body.twig'), '<p>{{ body }}</p>');
    fs.writeFileSync(
      accordionFile,
      [
        twigInclude('@components/heading/heading.twig'),
        twigEmbed('@layout/container/container.twig'),
        '  {% block content %}',
        `    ${twigInclude('./_body.twig')}`,
        '  {% endblock %}',
        '{% endembed %}',
      ].join('\n'),
    );

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, accordionFile);
    const output = renderGeneratedTwigModule(transformed.code, {
      title: 'Accordion',
      body: 'Panel body',
    });

    expect(transformed.code).not.toContain(
      'An error occurred whilst compiling',
    );
    expect(output).toContain('<h2>Accordion</h2>');
    expect(output).toContain('<section class="container">');
    expect(output).toContain('<p>Panel body</p>');
  });

  it('renders self-recursive includes without duplicate template ids', async () => {
    projectDir = makeTempProject();
    const menuItemFile = join(
      projectDir,
      'src/components/navigation/base/_menu-item.twig',
    );
    fs.mkdirSync(join(projectDir, 'src/components/navigation/base'), {
      recursive: true,
    });
    fs.writeFileSync(
      menuItemFile,
      [
        '<span>{{ label }}</span>',
        '{% if child %}',
        '  {% include "@components/navigation/base/_menu-item.twig" with {',
        '    label: child.label,',
        '    child: false,',
        '  } %}',
        '{% endif %}',
      ].join('\n'),
    );

    const twigPlugin = makeTwigModulePlugin(makeEnv(projectDir));
    const transformed = await transformTwigModule(twigPlugin, menuItemFile);
    const output = renderGeneratedTwigModule(transformed.code, {
      label: 'Parent',
      child: { label: 'Child' },
    });

    expect(transformed.code).not.toContain(
      'An error occurred whilst compiling',
    );
    expect(output).toContain('<span>Parent</span>');
    expect(output).toContain('<span>Child</span>');
    expect(output).not.toContain('There is already a template with the ID');
  });
});
