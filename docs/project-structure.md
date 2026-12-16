# Project Structure And Output

Emulsify Core reads `project.emulsify.json` once and normalizes project structure for Vite, Storybook, Twig namespaces, asset roots, and copy behavior.

## Project Configuration

When Core cannot read or parse `project.emulsify.json`, Vite and Storybook warn
that they ignored the file and show the reason and effective fallback settings.
Without environment overrides, the fallback is platform `none`, SDC off, and
output in `dist/`. The JSON diagnostic includes the line and column when Node
reports them. `emulsify-audit` reports the problem as
`project-config-resolution-failed`. Fix the file and restart the build or dev
process to load it. A missing file uses the defaults without a warning.

## Which Structure Should I Use?

| Project Type                                 | Recommended Structure                        | Platform Setting                 | Notes                                                                                                                            |
| -------------------------------------------- | -------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| New standalone design system                 | `src/components`                             | `none`                           | Good default for Twig, React, or mixed component libraries that do not need CMS-specific output behavior.                        |
| Existing root `./components` project         | Keep `./components`                          | `none`, `wordpress`, or `drupal` | Valid for upgrades. Do not create `src/` only to satisfy Emulsify Core.                                                          |
| Drupal SDC theme                             | `src/components` with SDC enabled            | `drupal`                         | Builds through `dist/components` and mirrors component output to root `./components` for Drupal consumption.                     |
| WordPress or Timber theme                    | `src/components`                             | `wordpress`                      | Uses Core's neutral WordPress adapter, emits to `dist/`, and leaves WordPress runtime integration to `emulsify-wordpress-theme`. |
| Multi-root design system                     | `variant.structureImplementations`           | `none`, `wordpress`, or `drupal` | Use explicit named roots such as `components`, `foundation`, `layout`, and `tokens`.                                             |
| CMS Twig project without a dedicated adapter | `src/components` or explicit structure roots | `none`                           | Use `none` for CMS or framework projects that do not need a named platform adapter.                                              |

## Supported Project Structures

### `src/components`

`src/components` is the recommended structure for new projects.

```text
src/
  components/
    button/
      button.twig
      button.stories.js
      button.scss
```

When `src/` exists, global styles and scripts can live elsewhere under `src/`, outside `src/components` and `src/util`.

#### Global Styles And Scripts

Frontend files under `src/` that are not inside a component root are treated as global: styles and scripts meant to apply across every page, or to affect every component, rather than to belong to one. Each such directory emits to `dist/global/<directory>/`, so `src/foundation/type.scss` becomes `dist/global/foundation/css/type.css`.

```text
src/
  components/
  foundation/
  base/
  global/
```

The build treats other directories under `src/` as global sources by default, with the exception of installed [skin packages](#skin-packages). `foundation/`, `base/`, and `global/` are the conventional names, and the develop reporter lists those three on their own `input` rows so you can see what each contributed; see [Develop Reporter](develop-reporter.md). Other directory names build identically but report under the `src/` row.

These directories are deliberately not Twig namespaces. A namespace exists so a template can `include()` another template, and global CSS and JS are not templates. Directories that do hold templates — `layout/` and `tokens/` — are discovered as namespaces automatically, as described in [Twig Namespace Roots](#twig-namespace-roots).

#### PHP Alongside Frontend Files

Server-side source can stay under `src/`, including Drupal classes such as
`src/Hook/PageTitleHooks.php`. Static asset copying and its build watch list
exclude `.php` (including a single version suffix such as `.php8`), `.phtml`,
`.inc`, `.module`, `.theme`, `.install`, `.profile`, and `.engine`,
case-insensitively, across all platforms and source roots. Directories containing
only these files produce no output; frontend files sharing a directory keep
their normal output paths. No `project.emulsify.json` changes are needed.

JavaScript and TypeScript source extensions (`.js`, `.jsx`, `.mjs`, `.cjs`,
`.ts`, `.tsx`, and their module-prefixed variants) are also excluded from the
static copy pass. This does not add them as build entries: entry discovery still
supports `.js`, `.jsx`, and `.scss`. Other asset types, including custom
extensions, keep the existing copy behavior. These extension exclusions are
not a general-purpose source or secret detector.

After upgrading, restart `npm run develop` or run a fresh build. With Core's
default output cleaning, that first build removes any previously copied PHP
and other excluded sources under `dist/`. Projects that disable output cleaning must remove those stale
generated copies themselves.

### Root `./components`

Root `./components` remains valid for existing projects.

```text
components/
  button/
    button.twig
    button.stories.js
    button.scss
```

Projects can keep authoring in root `./components`. Builds using that
directory as a fallback source keep their output in `dist/`. Drupal SDC
builds keep split output for the whole project and warn once if a source root
is `./components`, contains it, or sits inside it. Use a separate source
directory such as `src/components` to enable mirroring.

### `variant.structureImplementations`

`variant.structureImplementations` is explicit configuration in `project.emulsify.json`. When present, those directories are respected above fallback discovery.

```json
{
  "project": {
    "platform": "none",
    "name": "example",
    "machineName": "example"
  },
  "variant": {
    "structureImplementations": [
      { "name": "components", "directory": "./src/components/" },
      { "name": "foundation", "directory": "./src/foundation/" },
      { "name": "layout", "directory": "./src/layout/" },
      { "name": "tokens", "directory": "./src/tokens/" }
    ]
  }
}
```

Each implementation name becomes a structure root and Twig namespace, so templates can reference names such as `@components`, `@foundation`, `@layout`, and `@tokens`. Configured paths that resolve outside the project root are ignored.

When the Drupal adapter and `project.singleDirectoryComponents` are active,
Core stages directories containing a `*.component.yml` under
`dist/components/` and moves their built files to root `./components/`.
Each component keeps its path relative to its declared source root. The
directory holds its Twig templates and partials, metadata, compiled CSS and
JavaScript, source maps when enabled, and component assets. Files outside
those component directories keep their existing paths, as do shared chunks,
project assets, and Storybook styles.

If any declared source root is `./components/`, contains it, or is inside
it, Core emits one warning and retains the split output layout for the whole
project. This protects authored files from the mirror. To enable mirroring,
move the authored components to `src/components/` and update the structure
declaration. Place every other declared source root outside the mirror
destination as well.

### Skin Packages

Skin packages live in `src/skins/` when the project has a `src/` directory,
or `skins/` otherwise. Each installed skin needs a matching `skin.json` in
its package. A slot can load a module from `skins/<skin>/` beside the slot
or from the mirrored source path in the package. Core checks beside the
slot first, then the package, before checking the next inherited skin.

Core skips the package directory when it contains an installed skin. It
also skips beside module directories for installed skins during entry and
static asset discovery. Sass compiles the modules when a slot loads them.
See [where skin modules live](skins.md#where-skin-modules-live).

### Asset Roots

Asset files are discovered from the default asset roots and any additional
roots configured in `project.emulsify.json`. Use asset roots when a project
stores fonts, images, icons, or other static files outside the default
locations.

The default asset roots are root `./assets` and `./src/assets`. Additional
asset roots use `assets.roots` and are resolved relative to the project root:

```json
{
  "project": {
    "platform": "none",
    "name": "example",
    "machineName": "example"
  },
  "assets": {
    "roots": ["./design-system/assets", "./prototype-assets"],
    "rebase": true,
    "selfContainedOutput": true
  }
}
```

Each root is normalized into `projectStructure.assetRoots` as an absolute path.
Configured roots are deduplicated. Paths that resolve outside the project root
are ignored and reported by `emulsify-audit`. Existing root `assets/` and
`src/assets/` directories are still checked automatically for Sass/CSS
`@assets/...` URLs and Twig `source('@assets/...')` references.

Roots are resolved in precedence order — configured roots first, then `assets/`,
then `src/assets/` — which is the order Storybook serves them at `/assets`. The
Vite build and `emulsify-audit` read that same list, so `url('/assets/...')`
and `url('@assets/...')` resolve identically in stories, in built CSS, and in
the audit.

The asset controls are independent:

| Setting                      | Default | One-build environment override   | Effect                                                                                                                                           |
| ---------------------------- | ------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `assets.rebase`              | `true`  | `EMULSIFY_ASSET_REBASE`          | Resolves first-class asset aliases, repairs legacy asset URLs, and calculates the correct emitted depth.                                         |
| `assets.selfContainedOutput` | `true`  | `EMULSIFY_SELF_CONTAINED_OUTPUT` | Keeps or emits project assets under `dist/assets/`, so the output directory remains deployable by itself. Set `false` for lean source-tree URLs. |

Each override accepts `0`, `false`, `off`, or `no` to select false. With
`selfContainedOutput: false`, CSS points at each configured source root's real
project location. A Vite-emitted copy is removed only when an emitted CSS URL
was redirected to that source; copies referenced by JavaScript or other output
remain available. This mode is appropriate only when the complete theme
directory is deployed.

Setting `assets.rebase` to `false` disables the complete pipeline:
`@assets/...` URLs are not normalized, unresolved legacy CSS asset URLs are not
repaired, emitted CSS is not relativized by Emulsify, and Vite-emitted project
asset copies remain under `dist/assets/` regardless of `selfContainedOutput`.
See
[Asset References](asset-references.md#why-a-relative-path-is-not-portable).

## Story Roots

Stories remain colocated with components. Storybook discovers stories from the normalized source roots regardless of whether a project uses:

- `src/components`
- root `./components`
- one or more `variant.structureImplementations` directories

Supported story extensions are `*.stories.js`, `*.stories.jsx`, `*.stories.ts`, and `*.stories.tsx`. Release fixture coverage validates JavaScript/JSX stories.

## Twig Namespace Roots

Twig namespaces are derived from the same normalized project structure. For explicit structure implementations, each configured name becomes a namespace.

```twig
{{ include('@components/button/button.twig') }}
{{ include('@foundation/icon/icon.twig') }}
{{ include('@layout/grid/grid.twig') }}
{{ source('@tokens/colors/colors.twig') }}
```

For fallback structures, Emulsify Core exposes `@components` when a component root exists and may expose roots such as `@layout` or `@tokens` when those directories exist.

## Output Path Matrix

Vite builds into `dist/`. The paths below describe the final output.
For Drupal SDC projects that mirror, Core moves the component files out of
`dist/components/` after staging them there. Shared chunks, project assets,
and Storybook styles retain their configured locations.

| Project type                               | JS output                                                                                                                                                              | CSS output                                                                                                                                                              | Twig output                                                                                       | Component metadata                                    | Assets                                                                                                                  | Storybook styles                                             |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `src/components` `none` project            | `dist/components/<name>/js/<file>.js`; `.js` and `.jsx` entries both emit `.js`; global JS under `dist/global/**/js/*.js`                                              | `dist/components/<name>/css/<file>.css`; global CSS under `dist/global/**/css/*.css`                                                                                    | `dist/components/<name>/<file>.twig`                                                              | `dist/components/<name>/*.component.yml` when present | `dist/components/<name>/<asset>`                                                                                        | `dist/storybook/<source-path>/<cl-or-sb-file>.css`           |
| `src/components` `wordpress` project       | Same as `none`: `dist/components/<name>/js/<file>.js`; global JS under `dist/global/**/js/*.js`                                                                        | Same as `none`: `dist/components/<name>/css/<file>.css`; global CSS under `dist/global/**/css/*.css`                                                                    | `dist/components/<name>/<file>.twig`                                                              | `dist/components/<name>/*.component.yml` when present | `dist/components/<name>/<asset>`                                                                                        | `dist/storybook/<source-path>/<cl-or-sb-file>.css`           |
| `src/components` Drupal SDC project        | Mirrored to `components/<name>/<file>.js`; `.jsx` source is compiled, not copied                                                                                       | Mirrored to `components/<name>/<file>.css`                                                                                                                              | Mirrored to `components/<name>/<file>.twig`                                                       | Mirrored to `components/<name>/*.component.yml`       | Mirrored to `components/<name>/<asset>`                                                                                 | `dist/storybook/<source-path>/<cl-or-sb-file>.css`           |
| Root `./components` project                | `dist/components/<name>/js/<file>.js`; `.js` and `.jsx` entries both emit `.js`                                                                                        | `dist/components/<name>/css/<file>.css`                                                                                                                                 | `dist/components/<name>/<file>.twig`                                                              | `dist/components/<name>/*.component.yml` when present | `dist/components/<name>/<asset>`                                                                                        | `dist/storybook/<component-path>/<cl-or-sb-file>.css`        |
| Drupal SDC with explicit roots             | `components/<path>/<file>.js`                                                                                                                                          | `components/<path>/<file>.css`                                                                                                                                          | `components/<path>/<file>.twig`                                                                   | `components/<path>/*.component.yml`                   | `components/<path>/<asset>`                                                                                             | `dist/storybook/<project-relative-path>/<cl-or-sb-file>.css` |
| `variant.structureImplementations` project | Component-root JS/JSX can emit as `dist/js/<name>/<file>.js`; non-`components` roots preserve project-relative paths such as `dist/js/src/foundation/colors/colors.js` | Component-root CSS can emit as `dist/css/<name>/<file>.css`; non-`components` roots preserve project-relative paths such as `dist/css/src/foundation/colors/colors.css` | Copied under each named root, such as `dist/components/**`, `dist/layout/**`, or `dist/tokens/**` | Copied under the named root when present              | Copied under the named root, such as `dist/components/button/button.asset.txt` or `dist/foundation/colors/palette.json` | `dist/storybook/<project-relative-path>/<cl-or-sb-file>.css` |
| React-only Storybook project               | Storybook builds React stories directly; Vite entry output applies to discovered `.js`, `.jsx`, and `.scss` files in supported roots                                   | Same Sass routing as the matching project structure                                                                                                                     | Not emitted unless Twig files exist                                                               | Not emitted unless component metadata exists          | Copied when non-code assets exist in supported roots; `.jsx` source is excluded from static copying                     | Same Storybook style routing as the matching project         |

The Drupal SDC row with explicit roots applies to files in component
directories identified by `*.component.yml`. For files outside those
directories, use the general `variant.structureImplementations` row. That
row also applies to the whole project when an explicit source root overlaps
`./components/`.

## Entry And Copy Rules

Emulsify Core preserves current exclusion behavior for build inputs:

- Partial Sass files are not direct build entries.
- Stories are not compiled as production component assets.
- Component metadata is copied, not compiled.
- Minified files are excluded from entry generation.
- Test files are excluded from entry generation.
- Eligible `.jsx` files are compiled as production entries and emitted with `.js` filenames.
- JavaScript/TypeScript source extensions are excluded from static asset copying.
- PHP/Drupal source extensions listed above are excluded from static asset copying and its build watch list.
- `cl-*` and `sb-*` Storybook styles are routed to Storybook output paths.

Asset copying and entry generation both consume the normalized project structure model so roots, namespaces, and output paths stay aligned.

For Drupal projects, Core mirrors built SDC output when the Drupal adapter enables it, but library definitions stay project-owned. Core does not generate `*.libraries.yml`; themes should define libraries for the emitted bundles they attach.

For WordPress projects, Core keeps compiled output in `dist/` and does not emulate WordPress or Timber PHP runtime behavior. WordPress template loading, Timber context, and theme runtime integration belong in `emulsify-wordpress-theme`.
