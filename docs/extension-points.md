# Extension Points

| Tool                                                   | Project file                                       | Smallest example                                                                                                                        |
| ------------------------------------------------------ | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| [Vite](#vite-plugins-and-config-patches)               | `config/emulsify-core/vite/plugins.mts`            | `import tailwindcss from '@tailwindcss/vite'; export default [tailwindcss()];`                                                          |
| [Sass](#vite-plugins-and-config-patches)               | `config/emulsify-core/vite/plugins.mts`            | `export const extendConfig = () => ({ css: { preprocessorOptions: { scss: { additionalData: '$badge-space: 12px;' } } } });`            |
| [PostCSS](#postcss)                                    | `postcss.config.mjs`                               | `import autoprefixer from 'autoprefixer'; export default { plugins: [autoprefixer({ overrideBrowserslist: ['Safari 15'] })] };`         |
| [Storybook main](#storybook-main-overrides-and-addons) | `config/emulsify-core/storybook/main.js`           | `export default { addons: ['@storybook/addon-docs'] };`                                                                                 |
| [Storybook preview](#storybook-preview-overrides)      | `config/emulsify-core/storybook/preview.js`        | `export const parameters = { layout: 'centered' };`                                                                                     |
| [Storybook theme](#storybook-manager-theme)            | `config/emulsify-core/storybook/theme.js`          | `import { createEmulsifyTheme } from '@emulsify/core/storybook'; export default createEmulsifyTheme({ brandTitle: 'Design library' });` |
| [Preview head](#preview-and-manager-head-html)         | `config/emulsify-core/storybook/preview-head.html` | `<meta name="project-preview" content="badge" />`                                                                                       |
| [Manager head](#preview-and-manager-head-html)         | `config/emulsify-core/storybook/manager-head.html` | `<meta name="project-manager" content="library" />`                                                                                     |
| [Twig](#storybook-twigjs-extensions)                   | `config/emulsify-core/twig/extensions.js`          | `export default (Twig) => Twig.extendFunction('greeting', () => 'Hello');`                                                              |
| [ESLint](#eslint-stylelint-and-prettier)               | `eslint.config.js`                                 | `import core from '@emulsify/core/eslint'; export default [...core, { rules: { 'no-alert': 'error' } }];`                               |
| [Stylelint](#eslint-stylelint-and-prettier)            | `.stylelintrc.json`                                | `{ "extends": ["@emulsify/core/stylelint"], "rules": { "color-named": "never" } }`                                                      |
| [Prettier](#eslint-stylelint-and-prettier)             | `prettier.config.mjs`                              | `import core from '@emulsify/core/prettier' with { type: 'json' }; export default { ...core, printWidth: 100 };`                        |
| [Jest](#jest)                                          | `config/jest.config.js`                            | `export default { rootDir: '..', testEnvironment: '@emulsify/core/jest-environment-jsdom', transform: {} };`                            |
| [Pa11y](#accessibility-scan-concurrency)               | `config/emulsify-core/a11y.config.js`              | `export default { concurrency: 4 };`                                                                                                    |

## Directory Conventions

All paths start at the project root. The examples use ES modules
(`"type": "module"` in `package.json`) and Core's [npm dependency layout](https://github.com/emulsify-ds/emulsify-core/blob/b0910e2997e581e4ac95e4bfb924eae822fc7964/docs/dependency-contract.md#what-to-declare-in-a-project).
Keep the files in your own project. If two rows name the same file, put
both exports in it. Core reads just one Vite plugin file.

The [working project](https://github.com/emulsify-ds/emulsify-core/tree/b0910e2997e581e4ac95e4bfb924eae822fc7964/.github/fixtures/consumer/tool-customization) combines
the examples in one Twig badge story. Its [package.json](https://github.com/emulsify-ds/emulsify-core/blob/b0910e2997e581e4ac95e4bfb924eae822fc7964/.github/fixtures/consumer/tool-customization/package.json)
shows the commands and project dependencies. Use your installed Core version
in place of the fixture's tarball placeholder. Tailwind and Storybook Docs
are optional. Install them only if you use those examples. Declare `prettier`
in your project if you run its CLI. The preview
decorator imports React, so the project declares React and React DOM together.

Core contributors can check the guide with
`npm run fixtures:consumer -- --fixture tool-customization`. The runner packs
Core, installs it in a temporary project, checks formatting, linting and Jest,
builds the theme and Storybook, runs Pa11y and opens the story in both the
static build and the dev server.

## ESLint, Stylelint And Prettier

Keep Core's ESLint flat config first so your rules take precedence. For
Stylelint, use `extends` so relative plugin paths resolve from Core's config.
Prettier's shared config is JSON and needs the import attribute shown below.

**`eslint.config.js`**

```js
import core from '@emulsify/core/eslint';

export default [...core, { rules: { 'no-alert': 'error' } }];
```

**`.stylelintrc.json`**

```json
{
  "extends": ["@emulsify/core/stylelint"],
  "rules": { "color-named": "never" }
}
```

**`prettier.config.mjs`**

```js
import core from '@emulsify/core/prettier' with { type: 'json' };

export default { ...core, printWidth: 100 };
```

Run `eslint`, `stylelint` and `prettier` from the project root. If your
scripts pass `--config`, point it at your project file. Existing relative
paths into Core still work. The public imports above avoid depending on the
layout under `node_modules`.

## Jest

Run `jest --config config/jest.config.js`. Jest resolves `rootDir` relative
to the config file. The badge test uses the DOM and needs no transform.
Keep any transforms your own tests use.

**`config/jest.config.js`**

```js
export default {
  rootDir: '..',
  testEnvironment: '@emulsify/core/jest-environment-jsdom',
  transform: {},
};
```

**`src/components/badge/badge.test.js`**

```js
it('provides the project DOM environment', () => {
  const badge = document.createElement('span');
  badge.textContent = 'Hello';
  expect(badge.textContent).toBe('Hello');
});
```

## Accessibility scan concurrency

Core runs two Pa11y checks at a time by default. Set `concurrency` to a
positive integer in `config/emulsify-core/a11y.config.js` to change that
limit. The example in the table allows four. It does not change which
stories run or the order of their results. The runner waits for active
checks to finish before it closes the temporary Storybook server.

Build Storybook first, then run
`node node_modules/@emulsify/core/scripts/a11y.js -r`. The
[fixture's scan](https://github.com/emulsify-ds/emulsify-core/blob/b0910e2997e581e4ac95e4bfb924eae822fc7964/.github/fixtures/consumer/tool-customization/config/emulsify-core/a11y.config.js)
waits for its badge to appear. For a library with many stories, use a
selector shared by every story or keep the default wait action. Any issue
or failed check produces exit status 1. See [Accessibility](https://github.com/emulsify-ds/emulsify-core/blob/b0910e2997e581e4ac95e4bfb924eae822fc7964/docs/accessibility.md)
for story discovery, manual IDs, ignores and the optional WCAG 2.2 preset.

## Vite Plugins And Config Patches

Core loads the first existing file in this order.

1. `config/emulsify-core/vite/plugins.mjs`
2. `config/emulsify-core/vite/plugins.js`
3. `config/emulsify-core/vite/plugins.cjs`
4. `config/emulsify-core/vite/plugins.mts`
5. `config/emulsify-core/vite/plugins.ts`

The default export can be a Vite `PluginOption` or a factory that receives
the project context and returns one. Plugin options include individual plugins,
nested arrays, falsy entries such as `false`, and promises.

Use the default export to add plugins. Return a partial Vite config from
the named `extendConfig(config, { env })` hook. Core merges that patch into
its base config. For example, setting Sass `additionalData` keeps Core's
skin importer in place. The factory and hook run for both the theme build
and Storybook.

This example uses the [optional Tailwind packages](#tailwind-css). For
Sass alone, keep just `extendConfig`. Sass prepends the variable declaration
to each SCSS entry. Avoid injecting CSS rules here because each entry would
emit its own copy.

**`config/emulsify-core/vite/plugins.mts`**

```ts
import type { PluginOption } from 'vite';

export default async function plugins(): Promise<PluginOption[]> {
  const { default: tailwindcss } = await import('@tailwindcss/vite');
  return [tailwindcss()];
}

export function extendConfig() {
  return {
    css: {
      preprocessorOptions: {
        scss: { additionalData: '$badge-space: 12px;' },
      },
    },
  };
}
```

**`src/components/badge/badge.scss`**

```scss
.badge {
  padding: $badge-space;
  user-select: all;
}
```

### TypeScript extensions

Node.js loads `.mts` and `.ts` files with native type stripping. Use erasable syntax
such as annotations and interfaces. Enums, namespaces with runtime code, and
constructor parameter properties require transpilation. Use `import type` for
type-only imports and explicit file extensions for relative imports. Node
ignores `tsconfig.json` path aliases.

A `.mts` file is always an ES module. A `.ts` file follows the same module
rules as a `.js` file. Choose `.mts` for an ES module extension in a CommonJS
package or a package without a declared module type. [Node.js TypeScript documentation](https://github.com/nodejs/node/blob/v26.15.1/doc/api/typescript.md#type-stripping)

### Async extensions

Core awaits both the plugin factory and the config patch. The factory
above imports the Tailwind plugin asynchronously. A factory can also
accept `{ env }` and use `env.projectDir` to locate a project file.

## PostCSS

Vite reads the project's PostCSS config from its root. This example asks
Autoprefixer to support Safari 15 so the badge's `user-select` declaration
also gets a `-webkit-` prefix. Choose targets appropriate to your project.

**`postcss.config.mjs`**

```js
import autoprefixer from 'autoprefixer';

export default {
  plugins: [autoprefixer({ overrideBrowserslist: ['Safari 15'] })],
};
```

## Tailwind CSS

Install `tailwindcss@4` and `@tailwindcss/vite@4` in the project and use the
[Vite plugin above](#vite-plugins-and-config-patches). This example scans
only `src/components`. Tailwind resolves `@source` from the stylesheet, so
`../components` points to that directory. For a project with `./components`
as its source, use `../../components`. Add one `@source` per additional
source root. Keep generated files and dependencies out of the scan.

**`src/global/tailwind.css`**

```css
@import 'tailwindcss' source(none);
@source "../components";
```

Import the stylesheet from a JavaScript entry that Core discovers.

**`src/global/tailwind.js`**

```js
import './tailwind.css';
```

**Load `dist/tailwind.css` in the application.** This is the compiled
stylesheet containing utilities such as `.flex`. The copy at
`dist/global/tailwind.css` still contains the source directives.
Run the theme build before starting Storybook. Core's preview
[imports the built CSS](https://github.com/emulsify-ds/emulsify-core/blob/b0910e2997e581e4ac95e4bfb924eae822fc7964/docs/performance.md#storybook-css-loading). If you manage
your own preview CSS, include the compiled utilities there too.

Tailwind needs complete class names in templates. Map variants to full
class strings instead of constructing fragments such as `text-${color}-600`.

## Other Vite Frameworks

Use the same approach for other Vite-based frameworks.

1. Install the framework package in the consuming project.
2. Return its Vite plugin from `config/emulsify-core/vite/plugins.*`.
3. Import any required framework CSS or setup files from a discovered project entry or Storybook preview override.
4. Use `extendConfig()` only when the framework needs additional Vite config.

Emulsify Core should not carry optional framework dependencies for every consuming project. Keep those dependencies local to the project that uses them.

## Storybook Main Overrides And Addons

Use a default object or a factory receiving `{ env }`. Core merges the
returned fields shallowly, with special handling for addons and three hooks.

- Core runs `viteFinal`, `previewHead` and `managerHead` first. Each project
  hook gets Core's result as its first argument and the same remaining
  Storybook arguments. Return the updated Vite config or head HTML. Keep
  existing plugins, definitions and markup that your project needs.
- Core appends project addons to its a11y, links and themes addons. An
  object with the same package name replaces that addon's options in place.
  Export `replaceAddons = true` to supply the entire list.
- The named `extendConfig(config, { env })` hook runs last. Return the full
  config here. To replace a hook completely, assign the replacement in
  this step. A named `extendConfig` can also stand alone.

For Docs, list both `@storybook/addon-docs` and `storybook` at Core's exact
Storybook version in the project. The direct Storybook pin prevents npm from
installing a second copy to satisfy the addon's peer range. Follow the
[Docs installation steps](https://github.com/emulsify-ds/emulsify-core/blob/b0910e2997e581e4ac95e4bfb924eae822fc7964/docs/dependency-contract.md#optional-storybook-docs),
then add the addon to the main override.

Create `public/sample.txt` in the project before using this example. Storybook
resolves relative static directories from Core's installed `.storybook`
directory. Use `path.resolve(env.projectDir, 'public')` to serve the project's
file at `/sample.txt` and keep the static directories Core already mounted.

**`config/emulsify-core/storybook/main.js`**

```js
import path from 'node:path';

export default {
  addons: [
    '@storybook/addon-docs',
    { name: '@storybook/addon-a11y', options: {} },
  ],
  viteFinal(config) {
    return {
      ...config,
      define: { ...config.define, __PROJECT_LABEL__: JSON.stringify('Core') },
    };
  },
  previewHead: (head) => head + '<meta name="preview-hook" content="badge">',
  managerHead: (head) => head + '<meta name="manager-hook" content="library">',
};

export function extendConfig(config, { env }) {
  return {
    ...config,
    staticDirs: [...config.staticDirs, path.resolve(env.projectDir, 'public')],
  };
}
```

Core checks for `@storybook/addon-docs` after applying your default export
or config factory and running `extendConfig`. It recognizes the package name
or a resolved path, either as a string or in an addon object's `name`.
With Docs enabled, Core's story globs also match [MDX pages](storybook.md#optional-mdx-guides).

Core keeps project globs as written. If you replace `stories`, include your
own MDX patterns. If you append an MDX glob that overlaps a Core root, Core
adds only the other pages in that root at startup. Restart Storybook after
adding pages outside that glob, or remove the redundant glob.

If a main module has no default export and contains unrecognized exports,
Storybook lists them in the terminal. Review a legacy `configOverrides`
object before making it the default export.

## Storybook Manager Theme

The default export of `config/emulsify-core/storybook/theme.js` sets the
manager theme. Export the result of `createEmulsifyTheme()` from
`@emulsify/core/storybook` to change the brand title, image, link or link
target while keeping Core's theme. To control the whole manager theme,
export a complete Storybook theme instead. See the
[branding examples](storybook.md#manager-theme-and-branding).

**`config/emulsify-core/storybook/theme.js`**

```js
import { createEmulsifyTheme } from '@emulsify/core/storybook';

export default createEmulsifyTheme({ brandTitle: 'Design library' });
```

## Storybook Preview Overrides

The preview runs in the browser. Use ESM imports and keep Node APIs in
the main config. This example centers the story, sets the axe application
name and adds a density toolbar. The decorator gives the isolated badge a
main landmark. If your stories already include a main landmark, use a
different wrapper to avoid nesting them.

**`config/emulsify-core/storybook/preview.js`**

```js
import { createElement } from 'react';

export const parameters = {
  layout: 'centered',
  a11y: { config: { branding: 'design-system' } },
};

export const decorators = [
  (Story, { globals }) =>
    createElement('main', { 'data-density': globals.density }, Story()),
];

export const globalTypes = {
  density: {
    description: 'Vertical spacing',
    toolbar: { items: ['comfortable', 'compact'] },
  },
};

export const initialGlobals = { density: 'comfortable' };
```

Core accepts the following preview annotations as named exports or in a default
object with a plain `parameters` object. A valid named export takes precedence
over the same field in the default object.

| Annotations                                               | Merge behavior                                                                                                                                                                                                             |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `parameters`                                              | Recursively merge plain objects with Core's parameters. Project arrays and other values replace Core's value.                                                                                                              |
| `decorators`                                              | Core's platform decorator is first in the list. Project decorators wrap it. Core prepares legacy HTML before the wrapper receives the story and attaches platform behaviors after render. Core supplies `applyDecorators`. |
| `loaders`, `beforeEach`, `beforeAll`, `argTypesEnhancers` | Append project entries after Core's, preserving each list's order.                                                                                                                                                         |
| `globalTypes`, `initialGlobals`, `args`, `argTypes`       | Shallow merge by key. The project entry replaces Core's entry for the same key.                                                                                                                                            |
| `tags`                                                    | Keep the first occurrence of each tag, starting with Core's tags.                                                                                                                                                          |

Core reads parameters from a named `parameters` object first, then from
`default.parameters`. A flat default object is always read as parameters,
including keys such as `args` or `decorators`. To apply annotations, use named
exports or a default object with a plain `parameters` object, such as
`{ parameters: { layout: 'centered' }, decorators: [frame] }`.

If an existing preview module has no supported parameters or annotations, the
browser console lists its exports and the supported shapes. Rename the legacy
`overrideParams` export to `parameters` after reviewing the settings that will
take effect. A preview used only for side effects can export
`parameters = {}` to indicate an intentional empty override.

Core looks for the `.js` files at these paths. If the expected file is missing
and a sibling such as `preview.ts`, `preview.mjs`, `main.ts`, or `main.mjs`
exists, Storybook names the ignored file. Review its contents and use the `.js`
filename when you want Core to load the override.

Drupal projects can also set browser settings in this file.
Core's shim merges existing `window.drupalSettings` with its defaults.

## Storybook Twig.js Extensions

Put a synchronous default export in `config/emulsify-core/twig/extensions.js`.
Core calls it with each Twig instance after installing native helpers and any
enabled Drupal filters. This includes the Node compiler, the shared preview
runtime and each imported template in both development and static Storybook.
Keep the installer usable in Node and the browser. Registering a filter on
one Twig import in `preview.js` cannot update the other instances.

**`config/emulsify-core/twig/extensions.js`**

```js
export default function install(Twig) {
  Twig.extendFunction('greeting', () => 'Hello');
  Twig.extendFilter('shout', (value) => value.toUpperCase() + '!');
}
```

Use the function and filter in the template. The story receives
`__PROJECT_LABEL__` from [the project's Vite hook](#storybook-main-overrides-and-addons)
and passes it to Twig. The rendered badge reads **Hello CORE!**.

**`src/components/badge/badge.twig`**

```twig
<span id="project-badge" class="badge flex">{{ greeting() }} {{ label|shout }}</span>
```

**`src/components/badge/badge.stories.js`**

```js
/* global __PROJECT_LABEL__ */
import { renderTwig } from '@emulsify/core/storybook';
import template from './badge.twig';

export default {
  title: 'Examples/Badge',
  render: renderTwig(template),
  args: { label: __PROJECT_LABEL__ },
};

export const Default = {};
```

### Drupal filters

Emulsify Core registers its native Twig.js helpers automatically. Some projects
also need Drupal-compatible Twig.js filters and stubs from
[`@forumone/twig-drupal-filters`](https://github.com/forumone/twig-drupal-filters/blob/935fc1892c30008819656b575e609c5541fc106e/README.md), such
as `clean_class`, `clean_id`, `without`, `render`, `path`, `url`, `link()`, or
`attach_library()`, so Drupal-authored templates can compile in Storybook.

The `drupal` adapter enables these filters automatically. Projects using
`none` or `wordpress` can set `storybook.registerDrupalTwigFilters` to
`true` in `project.emulsify.json` to enable just the filters. Set it to
`false` to disable them even on Drupal. Restart Storybook after adding
an installer or changing the project config.

`@forumone/twig-drupal-filters` helps Twig.js compile and render Drupal-style filters in
Storybook, but it does not provide Drupal services. Stub functions such as
`attach_library()` keep templates from failing during Storybook rendering. The
Drupal runtime still owns library attachment and server-side behavior.

## Preview And Manager Head HTML

Core appends each optional HTML file to its own document before calling
the project's corresponding head hook. Put fonts, scripts and metadata for
rendered components in the preview head. Manager markup applies to the
Storybook interface.

**`config/emulsify-core/storybook/preview-head.html`**

```html
<meta name="project-preview" content="badge" />
```

**`config/emulsify-core/storybook/manager-head.html`**

```html
<meta name="project-manager" content="library" />
```

## Public Imports

Import the Storybook helpers from `@emulsify/core/storybook` and the shared
lint and format settings from `@emulsify/core/eslint`,
`@emulsify/core/stylelint` and `@emulsify/core/prettier`. Vite consumers can
import the shared config from `@emulsify/core/vite` and public plugin helpers
from `@emulsify/core/vite/plugins`.

`@emulsify/core/extensions/twig` exports `registerTwigExtensions` for native
helpers. Use the [project installer](#storybook-twigjs-extensions) to add
your own. The `defineReactExtension` export from
`@emulsify/core/extensions/react` is reserved for future support and
currently returns its input unchanged.
