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

Without explicit roots, `none` and `drupal` build `src/foundation/type.scss`
to `dist/foundation/type.css` and `src/site.js` to `dist/site.js`.
The `wordpress` adapter keeps discovered globals under `dist/global/` so
the Emulsify WordPress parent theme can load them. The same files build to
`dist/global/foundation/type.css` and `dist/global/site.js`.

```text
src/
  components/
  foundation/
  base/
  global/
```

Core also discovers other directories under `src/` as global sources, except
for installed [skin packages](#skin-packages). The [develop reporter](https://github.com/emulsify-ds/emulsify-core/blob/b0910e2997e581e4ac95e4bfb924eae822fc7964/docs/develop-reporter.md)
lists conventional names such as `foundation/`, `base/` and `global/` first.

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

When the Drupal mirror is active, `./components` must be a real output
directory or absent. A symlink there stops the build before Vite cleans
the output. Remove the link without deleting its target. Core can create
the output directory on the next build.

With declared roots, Core tracks generated files in
`components/.emulsify-sdc-copies.json`. Builds and watch updates use the
record to replace or remove files only while their contents match what
Core wrote. The mirror leaves edited files, untracked files and nested
symlinks alone and warns when they block a new file. On the first production
build without a record, Core also clears old source maps beside JavaScript
and CSS files it generated.

### `variant.structureImplementations`

Use `variant.structureImplementations` in `project.emulsify.json` to replace
fallback discovery with named source roots. Each name becomes a Twig namespace
and determines the [output path](#output-path-matrix). Core ignores paths
outside the project. When roots are nested, the most specific root determines
the output path and the Storybook rules for its files.

```json
{
  "project": {
    "platform": "none",
    "name": "example",
    "machineName": "example"
  },
  "variant": {
    "structureImplementations": [
      {
        "name": "components",
        "directory": "./src/components/",
        "storybook": ["inventory.json", "**/demos/**"]
      },
      { "name": "foundation", "directory": "./design/shared/" },
      { "name": "layout", "directory": "./src/layout/" },
      { "name": "tokens", "directory": "./src/tokens/" },
      { "name": "gallery", "directory": "./design/samples/", "storybook": true }
    ]
  }
}
```

In this example, `design/shared/type.scss` builds to `dist/foundation/type.css`.
The optional `storybook` key controls which files belong only to Storybook.

- `true` marks the entire root. Here, `design/samples/grid.scss` builds to
  `dist/storybook/gallery/grid.css`. Stories can still include templates
  from `@gallery`.
- An array of glob strings marks matching files relative to that root.
  Here, Core skips copying `src/components/inventory.json` and treats files
  under any `demos/` directory in that root as Storybook-only. A glob can
  match zero files.
- `false`, `[]`, or an omitted key leaves only the built-in
  [entry and copy rules](#entry-and-copy-rules) in effect.

Any other value, including an array with a non-string item, fails the build
with an error naming the root.

A root marked `"storybook": true` may be absent until you install a guide.
For every other missing root, including one with a list of Storybook globs,
`emulsify-audit` reports `missing-structure-implementation`.

When the Drupal adapter and `project.singleDirectoryComponents` are active,
Core stages directories containing a `*.component.yml` under
`dist/components/` and moves their built files to root `./components/`.
Each component keeps its path relative to its declared source root. If two
sources would produce the same component directory, the build stops and
names both sources. Give each component a distinct relative path.

The directory holds its Twig templates and partials, metadata, compiled CSS and
JavaScript, source maps when enabled, and component assets. Core removes
`dist/components/` when the mirror empties it. If files remain, Core keeps
them and warns once per build, listing the files. Mark any that belong only
to Storybook with the root's `storybook` key.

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
[Asset References](https://github.com/emulsify-ds/emulsify-core/blob/b0910e2997e581e4ac95e4bfb924eae822fc7964/docs/asset-references.md#why-a-relative-path-is-not-portable).

## Story Roots

Storybook looks for stories in every declared structure root, including roots
marked `"storybook": true`. With fallback discovery, it searches `src/` or
root `./components/`. Supported extensions are `*.stories.js`, `*.stories.jsx`,
`*.stories.ts`, and `*.stories.tsx`.

With the [Docs addon](extension-points.md#storybook-main-overrides-and-addons),
Core also discovers `.mdx` pages in these roots. The `storybook` key controls
[application output](storybook.md#storybook-only-output) independently of
Docs. Storybook reads stories and templates from source in both development
and static builds.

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

The table shows final paths with the default `dist/` output directory.
`<root>` is the declared name or the discovered directory name. `<path>`
is the directory inside that root. Core omits source prefixes such as
`src/` and directories above the root.

| Source or layout                                                          | Compiled JS and JSX                      | Compiled Sass                             | Copied Twig, metadata and assets |
| ------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------- | -------------------------------- |
| Declared global root on any platform, or discovered on `none` or `drupal` | `dist/<root>/<path>/<file>.js`           | `dist/<root>/<path>/<file>.css`           | `dist/<root>/<path>/`            |
| Discovered WordPress global root                                          | `dist/global/<root>/<path>/<file>.js`    | `dist/global/<root>/<path>/<file>.css`    | `dist/global/<root>/<path>/`     |
| Fallback `src/components` or root `./components` with split output        | `dist/components/<path>/js/<file>.js`    | `dist/components/<path>/css/<file>.css`   | `dist/components/<path>/`        |
| Explicit root named `components` with split output                        | `dist/js/<path>/<file>.js`               | `dist/css/<path>/<file>.css`              | `dist/components/<path>/`        |
| Mirrored Drupal SDC, with or without explicit roots                       | `components/<path>/<file>.js`            | `components/<path>/<file>.css`            | `components/<path>/`             |
| Storybook-only files in any root                                          | `dist/storybook/<root>/<path>/<file>.js` | `dist/storybook/<root>/<path>/<file>.css` | None                             |

WordPress adds `global/` only once. For example, `src/global/editor/editor.scss`
builds to `dist/global/editor/editor.css`. Imported assets and copied files
follow the same rule.

The Storybook-only row takes precedence in every layout. With explicit
roots, the Drupal SDC row applies to directories with a `*.component.yml`
that belongs to the application.
Files outside those directories follow the corresponding root's normal
routing. If any source root overlaps `./components/`, the whole project
keeps split output. See [Root `./components`](#root-components).

Projects using `none` or `wordpress` keep their output in `dist/`. React-only
projects follow the same rules. Core copies templates and metadata only
when present.

## Entry And Copy Rules

- Eligible `.js` and `.jsx` entries emit `.js` files. Sass entries emit `.css`.
- Sass partials, stories, minified files and tests are excluded from entry generation.
- Core copies component metadata alongside the component's Twig templates.
- JavaScript/TypeScript source extensions are excluded from static asset copying.
- PHP/Drupal source extensions listed above are excluded from static asset copying and its build watch list.
- Core never copies `.mdx` documentation into application output, regardless of the root.
  With declared roots, the Drupal mirror also excludes `.md` and `.markdown`
  documentation from component directories.
- Files named `sb-*` or `cl-*` are always Storybook-only, as are files selected
  by a root's `storybook` key. Core compiles eligible styles and scripts under
  `dist/storybook/<root>/` and skips copying Storybook-only Twig, YAML, JSON
  and other static files. Icons marked for Storybook stay out of the application's SVG sprite.

Keep templates used by the application outside Storybook-only paths. The
build does not check whether an application template includes a Storybook-only
template. Such an include can work in Storybook and fail after deployment.

For Drupal projects, Core mirrors built SDC output when the Drupal adapter enables it, but library definitions stay project-owned. Core does not generate `*.libraries.yml`; themes should define libraries for the emitted bundles they attach.

For WordPress projects, Core keeps compiled output in `dist/` and does not emulate WordPress or Timber PHP runtime behavior. WordPress template loading, Timber context, and theme runtime integration belong in `emulsify-wordpress-theme`.
