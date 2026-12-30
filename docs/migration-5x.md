# Upgrade from Emulsify Core 4.x to 5.x

If you use Core 3, follow the [4.x migration](https://github.com/emulsify-ds/emulsify-core/blob/b0910e2997e581e4ac95e4bfb924eae822fc7964/docs/migration-4x.md) first. The
examples below compare Core 4.6.1 with 5.0. Keep a copy of the last successful
build's file list and Storybook `index.json` so you can check deployed paths
and story IDs after the upgrade.

## Before you upgrade

While the project still uses Core 4.6 and Storybook 10, run the
[Storybook 11 readiness checks](audit.md#storybook-11-readiness) from the
project root. Save the findings and review the proposed edits.

```sh
npx --no-install emulsify-audit --storybook-11 --json
npx --no-install emulsify-audit --storybook-11 --fix --dry-run
```

Set any starting argument values you want to keep in `args` before removing
deprecated defaults. Apply the Storybook 11 configuration changes below when
you upgrade Core.

## Upgrade the runtime

**Core 5 requires Node.js 26.13.0 or later.** Projects on Node.js 22 or 24
must upgrade before installing Core 5. Core uses the same minimum for projects,
development and releases because its release tools require 26.13.0. An npm
engine warning on an older runtime becomes an install error with `engine-strict`.

Update your project's `package.json` and select a patched Node 26 LTS release
in local version managers, containers, CI and Storybook hosting. Core
contributors use the pins in Core's `.nvmrc` and `packageManager`.

```diff
-  "engines": { "node": ">=24.13.0" },
+  "engines": { "node": ">=26.13.0" },
```

After installing Core 5, preview the [upgrade checks](audit.md#core-5-upgrade-checks)
with `npx --no-install emulsify-audit --fix --dry-run`. The
`node-engine-mismatch` warning identifies a declared range that admits
older versions. `--fix` raises it to Core's minimum. Select the runtime
yourself in each environment.

For a prerelease check, install the candidate tarball in a scratch project.
After publication, update Core and any directly managed Storybook
packages together, then run `npm install` to regenerate the project's lockfile.

```diff
-    "@emulsify/core": "^4.6.1"
+    "@emulsify/core": "^5.0.0"
```

With npm 12, the consuming project's [install-script approvals](https://github.com/npm/cli/blob/v12.2.3/docs/lib/content/commands/npm-install-scripts.md)
govern its dependencies. Core's own approvals apply only to its checkout.
For Pa11y and browser checks, provision Chrome and set
`PUPPETEER_EXECUTABLE_PATH` or approve the browser installer in your project.

## Drop duplicate tooling dependencies

Core's shared ESLint configuration now counts both the project and Core
when checking imports. For example, a project can remove a duplicate
`js-yaml` declaration and keep `import { load } from 'js-yaml'`. Check
[what to declare in a project](https://github.com/emulsify-ds/emulsify-core/blob/b0910e2997e581e4ac95e4bfb924eae822fc7964/docs/dependency-contract.md#what-to-declare-in-a-project)
before pruning. Keep packages your code uses that Core does not supply.
Projects importing React should declare `react` and `react-dom` together on
major 18 or 19.

Core supplies TypeScript 6.0 for React/Vite, including JavaScript projects.
[Storybook 11.1](https://github.com/storybookjs/storybook/releases/tag/v11.1.0)
supports React docgen on TypeScript 7.1, but Core's ESLint stack still
requires a version below 6.1. Align any direct TypeScript dependency with
Core's `~6.0.3` range. The `typescript-version-mismatch` error catches
incompatible versions and ranges that can resolve outside it. `--fix`
uses Core's range. A compatible narrower pin can stay.

Core handles Sass glob imports itself. Existing stylesheet globs keep working.
If you import `@mlnop/vite-plugin-sass-glob-import` in a custom Vite config,
remove the redundant plugin or declare it in your own project.

Core 5 compiles Twig imports directly with Twig 3. Projects using
`npm run develop` or building Storybook need no replacement for
`@vituum/vite-plugin-twig`. If a custom Vite server relied on rendering
standalone `.twig` pages, configure that server's own page renderer.
Remove imports of Core's former `vituum-patch.js` adapter.

Core no longer ships `config/babel.config.js` or `babel-preset-minify`.
Vite already minifies production builds. Remove references to that file
and the `minify` preset from project Babel configs that relied on Core.
If you run a separate Babel build, configure its minification in the project.
Core's Jest transform still uses Babel 7.

Vite handles vendor prefixes in production CSS. Core still supplies
Autoprefixer and `config/postcss.config.js` for projects that opt in.
See [PostCSS](extension-points.md#postcss) to set project-specific targets.

## Reading npm audit in an Emulsify project

Compare `npm audit` with `npm audit --omit=dev`. If you list Core in
`dependencies`, npm counts its build and test tools in the production tree
even when your site serves only compiled assets. Use `npm explain glob` or
`npm explain <package>` to trace the installed version to its parent.

Review proposed changes before running [`npm audit fix --force`](https://github.com/npm/cli/blob/v12.2.3/docs/lib/content/commands/npm-audit.md).
It can downgrade a tool outside its declared range. A project-wide
[npm override](https://github.com/npm/cli/blob/v12.2.3/docs/lib/content/configuring-npm/package-json.md#overrides)
such as `"glob": "^13.0.6"` would also replace Core's `glob` 15 with an
unsupported major. Check the [Core 5 consumer review](https://github.com/emulsify-ds/emulsify-core/blob/b0910e2997e581e4ac95e4bfb924eae822fc7964/docs/security-5.0.0.md)
and update the affected parent packages when compatible releases are available.

## Update your Jest environment

Core replaces `jest-environment-jsdom` and its jsdom 26 dependency with a
Core environment backed by jsdom 31. Change either `'jsdom'` or
`'jest-environment-jsdom'` in your Jest config. In Whisk themes, edit
`config/jest.config.js`.

```diff
-  testEnvironment: 'jsdom',
+  testEnvironment: '@emulsify/core/jest-environment-jsdom',
```

After installing Core 5, preview **all** proposed audit fixes before applying
them. The audit can rewrite either old string literal. Update computed values
manually.

```sh
npx --no-install emulsify-audit --fix --dry-run
npx --no-install emulsify-audit --fix
```

Remove `jest-environment-jsdom` if you declared it solely for this setting.
Rerun your tests, including assertions that rely on DOM behavior.

## Prepare Storybook projects

Match `storybook` and packages published with it to Core's exact Storybook
version. If you use [Docs](https://github.com/emulsify-ds/emulsify-core/blob/b0910e2997e581e4ac95e4bfb924eae822fc7964/docs/dependency-contract.md#optional-storybook-docs),
replace a standalone `@storybook/addon-docs` dependency with this pair to
avoid installing a second copy of Storybook.

```sh
storybook_version=$(node -p "require('@emulsify/core/package.json').dependencies.storybook")
npm install --save-dev --save-exact "storybook@$storybook_version" "@storybook/addon-docs@$storybook_version"
```

For `storybook-version-mismatch`, `--fix` pins existing declarations of
`storybook` and the `@storybook/*` packages in Storybook's release map.
Packages with independent versions keep their own pins. For example,
`@storybook/storybook-deployer` stays at `2.8.16` when you upgrade Storybook
to `11.1.2`. The audit also leaves `@storybook/icons`, `@storybook/addon-designs`,
`@storybook/addon-coverage` and `@storybook/addon-styling-webpack` alone.

Retired packages require manual migration. Update the relevant configuration
and imports, remove the old dependency, then run `npm install` to refresh
the lockfile.

| Retired package                                                                             | What to use instead                                                                                                  |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `@storybook/addon-essentials`, `@storybook/addon-controls`, `@storybook/addon-interactions` | These features are built in. Remove the addon registrations.                                                         |
| `@storybook/addon-viewport`, `@storybook/addon-actions`                                     | Use the built-in features. Import presets from `storybook/viewport` and actions from `storybook/actions`.            |
| `@storybook/manager-api`, `@storybook/preview-api`, `@storybook/theming`, `@storybook/test` | Import from `storybook/manager-api`, `storybook/preview-api`, `storybook/theming` or `storybook/test`, respectively. |
| `@storybook/blocks`                                                                         | Install the Docs pair above and import from `@storybook/addon-docs/blocks`.                                          |
| `@storybook/test-runner`                                                                    | For Vite projects, migrate to `@storybook/addon-vitest`.                                                             |

### Optional Storybook guides

With [Docs enabled](extension-points.md#storybook-main-overrides-and-addons),
you can remove extra `.mdx` globs added solely to cover Core's story roots.
Keep any globs for other directories. If you replace `stories` entirely,
you still control MDX discovery.

A directory marked `"storybook": true` can be absent until the first guide
is installed. The audit still requires roots that specify an array of globs.

### Scripts and project overrides

Storybook 11 leaves the browser closed by default. Keep the existing config
directory and port when updating the script in `package.json`.
The default audit warns with `storybook-11-no-open` and `--fix` removes
the obsolete flag from `storybook dev`.

```diff
-  "storybook": "storybook dev -c node_modules/@emulsify/core/.storybook -p 6006 --no-open"
+  "storybook": "storybook dev -c node_modules/@emulsify/core/.storybook -p 6006"
```

If an earlier Core 5.0 build printed “Commit this file” for
`node_modules/@emulsify/core/.storybook/storybook.lock`, there's nothing to
commit. Reinstalling the updated Core package replaces the generated file
with [Core's copy](storybook.md).

Use Storybook's built-in viewport. Remove `@storybook/addon-viewport` from
the addon list and use `storybook/viewport` for viewport presets. In
`config/emulsify-core/storybook/preview.js`, keep the toolbar choices and move
the starting values into `initialGlobals`. Use named exports so Core recognizes
the preview annotations.

```diff
 export const globalTypes = {
-  theme: { defaultValue: 'light', toolbar: { items: ['light', 'dark'] } },
+  theme: { toolbar: { items: ['light', 'dark'] } },
 };
-export const parameters = {
-  viewport: { defaultViewport: 'mobile1' },
-  options: { storySort: { order: ['Intro', 'Components'] } },
+export const initialGlobals = {
+  theme: 'light',
+  viewport: { value: 'mobile1', isRotated: false },
 };
```

Move the removed sort order into the default export of
[`config/emulsify-core/storybook/main.js`](extension-points.md#storybook-main-overrides-and-addons).
Keep any other parameters and addon registrations in their original files.

```js
export default {
  storySorts: [{ order: ['Intro', 'Components'] }],
};
```

If your default export defines `viteFinal`, `previewHead` or `managerHead`,
it now receives Core's result. Remove any code that runs Core's hook a
second time. To replace a hook completely, assign it in the named
[`extendConfig` hook](extension-points.md#storybook-main-overrides-and-addons).

### Stories, controls and addons

Keep controls in `argTypes` and starting values in `args`. Convert CSF2
annotations to CSF3 objects and put the Docs subtitle under `docs`.

```diff
 export default {
   title: 'Components/Card',
-  argTypes: { label: { control: 'text', defaultValue: 'Read more' } },
-  parameters: { componentSubtitle: 'Content teaser' },
+  argTypes: { label: { control: 'text' } },
+  args: { label: 'Read more' },
+  parameters: { docs: { subtitle: 'Content teaser' } },
 };
-export const Basic = Template.bind({});
-Basic.story = { name: 'Simple card' };
+export const Basic = { render: Template, name: 'Simple card' };
```

Import `LinkTo` as the default export of `@storybook/addon-links/react`
and `linkTo` as a named export of `@storybook/addon-links`. Review custom
decorators and addons against the [Storybook 11 migration guide](https://github.com/storybookjs/storybook/blob/v11.1.0/MIGRATION.md#from-version-10x-to-1100).

| Before                                                | After                                                                                                                                 |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `context.kind` and `context.story`                    | `context.title` and `context.name`                                                                                                    |
| `context.argTypes`                                    | Read the component or story's declared `argTypes`.                                                                                    |
| `<LinkTo kind="Card" story="Basic">Open</LinkTo>`     | `<LinkTo title="Card" name="Basic">Open</LinkTo>`                                                                                     |
| `linkTo({ kind: 'Card', story: 'Basic' })`            | `linkTo('Card', 'Basic')`                                                                                                             |
| `useThemeParameters()`                                | `context.parameters.themes`                                                                                                           |
| `import { global } from '@storybook/global'`          | Use `globalThis` directly.                                                                                                            |
| React props described only by `propTypes`             | Add JSDoc or TypeScript prop types for server docgen, or set `features.docgenServer` to `false` in main to retain builder extraction. |
| Imports from undeclared `@testing-library/*` packages | Declare the packages you import in the project.                                                                                       |
| `@storybook/test-runner`                              | Migrate interaction checks to a supported runner such as the Storybook Vitest addon for Vite.                                         |
| `// @flow` and Flow types                             | Convert to JavaScript or TypeScript and remove the pragma.                                                                            |

Review removed feature flags and vision simulations in the
[readiness findings](audit.md#storybook-11-readiness). For example, remove
`features.legacyDecoratorFileOrder` and check decorator order. Remove
`globals: { vision: 'protanomaly' }` or choose a supported simulation such as
`'protanopia'` if that fits the test. These simulate different conditions.

## Simplify Storybook branding

Existing complete themes still work. To keep only a custom title and logo,
replace a copied manager palette in `config/emulsify-core/storybook/theme.js`
with [`createEmulsifyTheme()`](storybook.md#use-your-project-brand).
Remove any duplicated manager styles from `manager-head.html`.

```js
import { createEmulsifyTheme } from '@emulsify/core/storybook';

export default createEmulsifyTheme({
  brandTitle: 'Design library',
  brandImage: './assets/images/logo.svg',
});
```

## Place skin modules beside slots

Existing skin packages still work. Optionally move a module such as
`src/skins/dawn/components/card/_card-skin.scss` to
`src/components/card/skins/dawn/_card-skin.scss` and update its relative Sass
imports. Keep `skin.json`, shared Sass, tokens and assets in the package.
For each skin in the inheritance chain, Core checks beside the slot and
then in the package. Two copies for the same skin and slot fail the build.
Core skips installed skin directories during ordinary entry and copy
discovery. Move standalone entry points out of these directories or load
their styles through a slot.
See [where skin modules live](skins.md#where-skin-modules-live).

## Update library paths

Update application libraries, deploy scripts and any links to compiled files.
Global scripts and styles now sit beside their copied files. Declared roots
use `dist/<root>/` on every platform. Discovered roots use the same layout on
`none` and `drupal`. WordPress keeps discovered globals under `dist/global/`
so the current parent theme still finds them, including block editor files
under `dist/global/editor/`. If you enqueue files by hand, remove the old
`css/` or `js/` subdirectory. For a root at `src/foundation/` named
`foundation`, check the following references.

| File and configuration                                     | Core 4.6.1                                  | Core 5                                  |
| ---------------------------------------------------------- | ------------------------------------------- | --------------------------------------- |
| `type.scss`, declared root                                 | `dist/css/src/foundation/type.css`          | `dist/foundation/type.css`              |
| `type.js`, declared root                                   | `dist/js/src/foundation/type.js`            | `dist/foundation/type.js`               |
| `type.scss`, discovered on WordPress                       | `dist/global/foundation/css/type.css`       | `dist/global/foundation/type.css`       |
| `type.twig`, discovered on WordPress                       | `dist/global/foundation/type.twig`          | `dist/global/foundation/type.twig`      |
| `type.scss`, discovered on `none` or `drupal` without SDC  | `dist/global/foundation/css/type.css`       | `dist/foundation/type.css`              |
| `type.scss`, discovered on Drupal with SDC (Whisk default) | `dist/global/foundation/type.css`           | `dist/foundation/type.css`              |
| `src/styles.scss`, directly in `src/` on Drupal with SDC   | `dist/global/styles.css`                    | `dist/styles.css`                       |
| `type.twig`, discovered on `none` or `drupal`              | `dist/global/foundation/type.twig`          | `dist/foundation/type.twig`             |
| `sb-type.scss`, declared root                              | `dist/storybook/src/foundation/sb-type.css` | `dist/storybook/foundation/sb-type.css` |
| `sb-type.js`, declared root                                | `dist/js/src/foundation/sb-type.js`         | `dist/storybook/foundation/sb-type.js`  |
| `guide.mdx`, declared root                                 | `dist/foundation/guide.mdx`                 | Read from source only                   |

Run `npx --no-install emulsify-audit --fail-on error` to catch
[`stale-compiled-reference`](audit.md#compiled-file-references) in Drupal
libraries, theme info and WordPress enqueue or registration calls. The audit
uses the build's output paths and checks for missing files when `dist/`
exists. `--fix` rewrites only unambiguous paths. Check dynamic PHP URLs,
deployment scripts and excluded files yourself.

For split output, a declared `components` root keeps `dist/css/<path>/`
and `dist/js/<path>/`. Discovered components keep their `css/` and `js/`
directories under `dist/components/<path>/`. See the
[output path matrix](project-structure.md#output-path-matrix).

### Separate Storybook files

Files with `sb-` or `cl-` names belong to Storybook. Rename any prefixed file
that your application needs. Remove steps that copy `.mdx` into the application.
Core skips MDX in every root.

To exclude additional files, add `storybook` to the corresponding entries
under [`variant.structureImplementations`](project-structure.md#variantstructureimplementations)
in `project.emulsify.json`. Use `true` for a whole root or globs relative to
that root for selected files.

```diff
-  { "name": "components", "directory": "./src/components/" },
-  { "name": "gallery", "directory": "./src/gallery/" }
+  { "name": "components", "directory": "./src/components/", "storybook": ["inventory.json", "**/demos/**"] },
+  { "name": "gallery", "directory": "./src/gallery/", "storybook": true }
```

Here `src/gallery/grid.js` builds to `dist/storybook/gallery/grid.js`.
Core skips copying the inventory, demo templates and other Storybook-only
static files. [Storybook reads them from source](storybook.md#storybook-only-output).
Check application Twig includes yourself. The build does not flag references
to templates excluded from application output.

## Check Drupal SDC output

With `project.singleDirectoryComponents` enabled and declared roots,
Core 4.6.1 added complete single-directory components alongside split output.
Core 5 stages each directory containing a `*.component.yml` in
`dist/components/` and leaves one complete copy in `./components/`.

| References in a project with a declared `components` root | Core 4.6.1 split copy            | Core 5 final location       |
| --------------------------------------------------------- | -------------------------------- | --------------------------- |
| Stylesheet                                                | `dist/css/card/card.css`         | `components/card/card.css`  |
| Script                                                    | `dist/js/card/card.js`           | `components/card/card.js`   |
| Template                                                  | `dist/components/card/card.twig` | `components/card/card.twig` |

The same `stale-compiled-reference` check uses the final mirror location.
Review `--fix --dry-run` for split copies. After applying the fixes, build
again and confirm that the theme loads the assets from `components/`.

The Drupal mirror requires a real output directory. If `./components`
is a symlink, for example to `dist/components`, the build stops before
cleaning the staging area. Back up any authored files, remove the link
without deleting its target and let Core create a real output directory.

Keep `components/.emulsify-sdc-copies.json` with the local output from
4.6.1. Core 5 reads this record to refresh generated files and remove
stale ones while preserving edits. If an earlier prerelease or a manual
copy step left files without a record, back up your work and move the
untracked output aside before rebuilding. Check your deployment for old
split copies and remove them from deploy lists.

Point project-owned libraries at the final paths and remove any steps that
assemble those directories. Deploy `dist/` alongside `components/` for shared
chunks and assets. Check each component's YAML, Twig, partials and owned
assets beside its compiled files. Core removes an empty `dist/components/`
and warns about files left there.

If any declared source or asset root is `./components/`, contains it or sits
inside it, Core warns once and keeps split output for the whole project.
To enable mirroring, move the authored files first, then change the root
from `"directory": "./components/"` to `"directory": "./src/components/"`
and move any other overlapping roots outside `./components/`.

## Migrate lint extensions

ESLint 10 uses `eslint-plugin-import-x` under the shared `import/*` rule IDs.
Rename project settings in flat configs and keep your existing rule names.
`--fix` handles literal `legacy-eslint-import-setting` warnings. Merge
settings manually if the new key already exists.

```diff
 settings: {
-  'import/ignore': ['[.]scss$'],
-  'import/resolver': { node: { extensions: ['.js', '.jsx'] } },
+  'import-x/ignore': ['[.]scss$'],
+  'import-x/resolver': { node: { extensions: ['.js', '.jsx'] } },
 },
```

Core enables JSX in ESLint's JavaScript parser. JSX decorators in
`*.stories.js` need no extra parser. You can remove `parserOptions.babelOptions`
from your project config. ESLint's default parser ignores it if left in place.
If you used Babel only for JSX, remove `parser: babelParser` and the
`@babel/eslint-parser` import too. For other syntax extensions, choose a
parser that supports them and ESLint 10.

For an opt-in Stylelint 18 BEM check, change the plugin path and remove the
old dependency. `--fix` resolves `legacy-stylelint-bem-plugin` by replacing
the plugin name and keeping the `plugin/selector-bem-pattern` options.
Remove the unused dependency yourself.

```diff
-  "plugins": ["stylelint-selector-bem-pattern"],
+  "plugins": ["@emulsify/core/stylelint/selector-bem-pattern"],
   "rules": {
     "plugin/selector-bem-pattern": { "preset": "bem" }
   }
```

The shared [`emulsify/structure-skin` rule](component-authoring.md#structure-and-skin-partials)
checks structure and skin partials separately. For example, if
`_card-structure.scss` sets both `display: grid` and `color: navy`, keep
`display` there and move `color` to `_card-skin.scss`. Include a reason for
each rule disable.

## Verify the upgrade

Regenerate the lockfile after your final manifest edits. Test a clean
`npm ci` and run the project's lint, test, build and Storybook
scripts. Run `npx --no-install emulsify-audit --json` again. Core 5 checks
Storybook 11 settings by default.
Compare deployed paths and story IDs with the saved baseline. Check controls,
links, themes, accessibility, Docs source snippets and keyboard navigation
in development and the static build using a
[supported browser](storybook.md) such as Chrome 147 or later.
