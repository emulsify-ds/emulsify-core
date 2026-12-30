# Extension Points

Emulsify Core provides shared Vite and Storybook conventions. Project-specific framework tooling should live in the consuming project and connect through documented extension points.

## Directory Conventions

Project-level extension locations live under `config/emulsify-core`:

| Extension Type              | Directory                             | Why                                                                                |
| --------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------- |
| Vite plugins/config patches | `config/emulsify-core/vite/`          | Build-time Vite extensions are loaded only by Node/Vite.                           |
| Storybook overrides         | `config/emulsify-core/storybook/...`  | Storybook preview/head overrides are project-facing assets that Storybook imports. |
| A11y config                 | `config/emulsify-core/a11y.config.js` | Configure Pa11y ignores, manual Storybook IDs, and Storybook discovery behavior.   |

Vite extensions should use `config/emulsify-core/vite/`. Storybook overrides should continue using `config/emulsify-core/storybook/`, and the a11y script continues to read `config/emulsify-core/a11y.config.js`.

### Accessibility scan concurrency

Accessibility scans run at most two Pa11y checks (and their browsers) at once.
Projects can optionally set a positive integer `concurrency` in
`config/emulsify-core/a11y.config.js`:

```js
export default {
  concurrency: 4,
};
```

Every configured and discovered story is still scanned, and reports retain
story input order. The runner waits for active checks before closing its
temporary Storybook server, including when a check rejects. Any reported issue
or failed check produces exit status 1. This bounds browser count; it is not
a claim about elapsed time or memory savings on a particular consumer.

For optional rule selection, see the
[WCAG 2.2 accessibility preset](accessibility.md). Importing the preset is
independent of the concurrency setting and is not required for existing themes.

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

```js
export default [myVitePlugin()];
```

```js
export default ({ env }) => [myVitePlugin({ env })];
```

Projects can also export `extendConfig()` when they need to patch Vite config beyond adding plugins:

```js
export const extendConfig = (config, { env }) => ({
  define: {
    __PROJECT_NAME__: JSON.stringify(env.machineName),
  },
});
```

Use plugin arrays for normal framework integration. Use `extendConfig()` only when a plugin does not expose the needed config directly.

### TypeScript extensions

A `plugins.ts` file can use type annotations and type-only imports.

```ts
import type { Plugin } from 'vite';

type ProjectContext = { env: { machineName: string } };

export default ({ env }: ProjectContext): Plugin => ({
  name: 'project-name',
  config: () => ({
    define: {
      __PROJECT_NAME__: JSON.stringify(env.machineName),
    },
  }),
});
```

Node.js loads these files with native type stripping. Use erasable syntax
such as annotations and interfaces. Enums, namespaces with runtime code, and
constructor parameter properties require transpilation. Use `import type` for
type-only imports and explicit file extensions for relative imports. Node
ignores `tsconfig.json` path aliases.

A `.mts` file is always an ES module. A `.ts` file follows the same module
rules as a `.js` file. Choose `.mts` for an ES module extension in a CommonJS
package or a package without a declared module type. [Node.js TypeScript documentation](https://nodejs.org/download/release/latest-lithium/docs/api/typescript.html#type-stripping)

### Async extensions

Core awaits the plugin factory and the `extendConfig()` patch. For example,
an extension can load a local plugin and read build-time settings.

```js
import { readFile } from 'node:fs/promises';

export default async ({ env }) => {
  const { default: projectPlugin } = await import('./project-plugin.mjs');
  return [projectPlugin({ env })];
};

export const extendConfig = async () => {
  const tokens = await readFile(
    new URL('./tokens.json', import.meta.url),
    'utf8',
  );

  return {
    define: {
      __PROJECT_TOKENS__: JSON.stringify(JSON.parse(tokens)),
    },
  };
};
```

## Tailwind CSS

For Tailwind CSS v4, install Tailwind in the project:

```sh
npm install tailwindcss @tailwindcss/vite
```

Add the Tailwind Vite plugin from the project extension file:

```js
// config/emulsify-core/vite/plugins.mjs
import tailwindcss from '@tailwindcss/vite';

export default () => [tailwindcss()];
```

Create a CSS file that imports Tailwind. This example places it under `src/global`, but the file can live anywhere that makes sense for the project:

```css
/* src/global/tailwind.css */
@import 'tailwindcss';

/* Choose the source roots your project uses. */
@source "../components";
@source "../../components";
@source "../foundation";
@source "../layout";
@source "../tokens";
```

The `@source` lines are optional when Tailwind's automatic detection already sees the right files, but they make multi-root Emulsify projects explicit. Use `../components` for `src/components`, `../../components` for root `./components`, and add one line for each `variant.structureImplementations` root that should be scanned. Keep `@source` paths focused on active component source directories so Tailwind does not scan generated output, archived templates, or dependency folders.

For production builds, import the Tailwind CSS file from a discovered JavaScript entry:

```js
// src/global/tailwind.js
import './tailwind.css';
```

For Storybook development, import the same CSS file from the project preview override so Twig and React stories see the same utility classes:

```js
// config/emulsify-core/storybook/preview.js
import '../../../src/global/tailwind.css';

export const parameters = {};
```

Tailwind detects complete class names in Twig, React, and other templates. Avoid constructing utility class fragments dynamically, such as `text-${color}-600`; map variants to complete class strings instead.

## Other Vite Frameworks

Other Vite-based framework integrations follow the same pattern:

1. Install the framework package in the consuming project.
2. Return its Vite plugin from `config/emulsify-core/vite/plugins.*`.
3. Import any required framework CSS or setup files from a discovered project entry or Storybook preview override.
4. Use `extendConfig()` only when the framework needs additional Vite config.

Emulsify Core should not carry optional framework dependencies for every consuming project. Keep those dependencies local to the project that uses them.

## Storybook Main Overrides And Addons

Projects can provide `config/emulsify-core/storybook/main.js` to extend the shared Storybook main configuration. Use this for Storybook features that belong in Node-side config, such as addons, additional static directories, or final config shaping.

Use a default export for an override object or config factory. The named
`extendConfig` hook also works on its own. When a main module has no default
export and contains unrecognized exports, Storybook lists them in the terminal.
If your file exports the legacy `configOverrides` name, review those settings
before exporting them as the default. The default export makes the settings
take effect.

Project addons are appended to the Emulsify Core defaults, so a project can add
one addon without repeating `@storybook/addon-a11y`, `@storybook/addon-links`,
or `@storybook/addon-themes`. Choose additional addons that support Core's
Storybook version.

For Docs, list both `@storybook/addon-docs` and `storybook` at Core's exact
Storybook version in the project. The direct Storybook pin prevents npm from
installing a second copy to satisfy the addon's peer range. Follow the
[Docs installation steps](dependency-contract.md#optional-storybook-docs),
then add the addon to the main override.

```js
// config/emulsify-core/storybook/main.js
export default {
  addons: ['@storybook/addon-docs'],
};
```

Core checks for `@storybook/addon-docs` after applying your default export
or config factory and running `extendConfig`. It recognizes the package name
or a resolved path, either as a string or in an addon object's `name`.
With Docs enabled, Core's story globs also match [MDX pages](storybook.md#optional-mdx-guides).

Core keeps project globs as written. If you replace `stories`, include your
own MDX patterns. If you append an MDX glob that overlaps a Core root, Core
adds only the other pages in that root at startup. Restart Storybook after
adding pages outside that glob, or remove the redundant glob.

Addon objects are also supported. If a project provides the same addon package name as a default addon, the project entry replaces the default entry so options can be customized without creating duplicates.

```js
// config/emulsify-core/storybook/main.js
export default {
  addons: [
    {
      name: '@storybook/addon-a11y',
      options: {},
    },
  ],
};
```

When a project intentionally wants to replace the full addon list, export `replaceAddons`.

```js
// config/emulsify-core/storybook/main.js
export const replaceAddons = true;

export default {
  addons: ['@storybook/addon-docs'],
};
```

For advanced cases, export `extendConfig()`. It receives the already-merged Storybook config and the resolved Emulsify environment.

```js
// config/emulsify-core/storybook/main.js
export function extendConfig(config, { env }) {
  const staticDirs = [...(config.staticDirs || [])];
  if (env.platform === 'none') {
    staticDirs.push('public');
  }

  return {
    ...config,
    staticDirs,
  };
}
```

## Storybook Manager Theme

The default export of `config/emulsify-core/storybook/theme.js` sets the
manager theme. Export the result of `createEmulsifyTheme()` from
`@emulsify/core/storybook` to change the brand title, image, link or link
target while keeping Core's theme. To control the whole manager theme,
export a complete Storybook theme instead. See the
[branding examples](storybook.md#manager-theme-and-branding).

## Storybook Preview Overrides

Projects can provide `config/emulsify-core/storybook/preview.js` to override or extend Storybook preview parameters. Missing override files are ignored. Storybook passes `a11y.config` to `axe.configure`. The example changes the application name in axe help URLs and keeps Core's enabled rules.

```js
export const parameters = {
  layout: 'centered',
  a11y: {
    config: {
      branding: 'design-system',
    },
  },
};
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

```js
import { createElement } from 'react';

export const decorators = [
  (Story, { globals }) =>
    createElement('div', { 'data-density': globals.density }, Story()),
];

export const globalTypes = {
  density: {
    description: 'Vertical spacing',
    toolbar: { items: ['comfortable', 'compact'] },
  },
};

export const initialGlobals = { density: 'comfortable' };
```

If an existing preview module has no supported parameters or annotations, the
browser console lists its exports and the supported shapes. Rename the legacy
`overrideParams` export to `parameters` after reviewing the settings that will
take effect. A preview used only for side effects can export
`parameters = {}` to indicate an intentional empty override.

Core looks for the `.js` files at these paths. If the expected file is missing
and a sibling such as `preview.ts`, `preview.mjs`, `main.ts`, or `main.mjs`
exists, Storybook names the ignored file. Review its contents and use the `.js`
filename when you want Core to load the override.

Preview overrides are loaded in the browser-bundled Storybook preview through Vite-safe imports. They should not rely on CommonJS `require()`.

Drupal projects can use the same preview override to add project-specific browser settings. Emulsify Core's Drupal Storybook shim provides neutral `window.drupalSettings` defaults, then merges existing project-provided values when the shim loads:

```js
window.drupalSettings = {
  ...(window.drupalSettings || {}),
  exampleModule: {
    apiUrl: '/example-endpoint',
  },
};
```

## Storybook Twig.js Extensions

Emulsify Core registers its native Twig.js helpers automatically. Some projects
also need Drupal-compatible Twig.js filters and stubs from
[`@forumone/twig-drupal-filters`](https://github.com/forumone/twig-drupal-filters), such
as `clean_class`, `clean_id`, `without`, `render`, `path`, `url`, `link()`, or
`attach_library()`, so Drupal-authored templates can compile in Storybook.

Projects using the `drupal` platform adapter get those filters automatically:

```json
{
  "project": {
    "platform": "drupal"
  }
}
```

`none` and `wordpress` projects can opt into only the Twig.js filters without
enabling Drupal behavior attachment, mirrored SDC output, or other Drupal
adapter behavior:

```json
{
  "project": {
    "platform": "wordpress"
  },
  "storybook": {
    "registerDrupalTwigFilters": true
  }
}
```

Restart Storybook after changing `project.emulsify.json`. The setting applies to
Storybook's shared Twig runtime and to imported `.twig` modules generated by
Emulsify Core's Vite plugin.

`@forumone/twig-drupal-filters` helps Twig.js compile and render Drupal-style filters in
Storybook, but it does not provide Drupal services. Stub functions such as
`attach_library()` keep templates from failing during Storybook rendering; the
real Drupal runtime still owns library attachment and server-side behavior.

## Preview And Manager Head HTML

Preview head and manager head HTML remain separate extension points through:

- `config/emulsify-core/storybook/preview-head.html`
- `config/emulsify-core/storybook/manager-head.html`

Use preview head for markup needed inside the story iframe, such as fonts, meta tags, or scripts that rendered components depend on. Use manager head for Storybook chrome only.

## Public Imports

Emulsify Core exposes stable public package paths:

`defineReactExtension` is reserved for future React extension support. It currently returns the input unchanged. Adopting the import path is safe; the runtime is intentionally a no-op until the registry lands.

```js
import { renderTwig } from '@emulsify/core/storybook';
import { registerTwigExtensions } from '@emulsify/core/extensions/twig';
import { defineReactExtension } from '@emulsify/core/extensions/react';
```

Vite consumers can import the shared config from `@emulsify/core/vite` and public Vite plugin helpers from `@emulsify/core/vite/plugins`.
