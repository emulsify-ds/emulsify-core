# Performance

Emulsify Core favors predictable output and simple project configuration. The defaults are suitable for small and medium component libraries, and the release fixtures cover the main supported structures. Larger libraries should keep source roots intentional and use the fixture commands below to compare changes.

For repeated developer-workload measurements, use the opt-in
[audit, resolver, and browser benchmarks](../scripts/benchmarks/README.md).
The [4.5.0 measurements](releases/4.5.0-performance.md) distinguish release
behavior changes from the measured grouped-resolver optimization.

## Accessibility Checks

The accessibility runner reuses one browser and opens a separate page for each
story. The default concurrency of two checks limits how many pages are scanned
at the same time. The browser benchmark measures run duration and sampled peak
browser memory. [Browser benchmark instructions](../scripts/benchmarks/README.md#run-the-workloads)

## Development Rebuilds

The Vite build in `npm run develop` watches project sources. Core excludes
`node_modules/`, `.git/`, Vite's cache and the build output so a timestamp
change in an installed package cannot start another build. Core also excludes
`components/` when it holds mirrored output. Projects that use `components/`
as a source root still get rebuilds there.

Restart `npm run develop` after changing installed dependencies, as you would
with Vite's dev server. Vite follows symlinks to their real paths, so edits to
linked packages outside `node_modules/` still trigger
[rebuilds](develop-reporter.md#rebuilds).

## Development Sourcemaps

`vite build --watch` leaves JavaScript and CSS readable and emits external maps
for JavaScript and direct stylesheet entries. One-shot production builds minify
both and omit maps:

```js
build: {
  sourcemap: watching,
  minify: !watching,
  cssMinify: !watching,
}
```

Vite normally discards the Sass/PostCSS map when a build extracts CSS as a
Rollup asset. Core retains the combined map for each direct stylesheet entry,
attaches it to the finalized CSS, and rebases source paths when Drupal moves a
component map from `dist/components/` to root `components/`. Final asset URL
rewrites preserve line mappings; a length-changing URL can shift columns inside
that value without changing the selector or declaration's source line.

Development maps remain on disk for devtools but are excluded from reporter
counts, sizes, largest-file summaries, verbose listings, and rebuild details.

## Storybook Startup

On December 22, 2026, the [startup benchmark](../scripts/benchmarks/README.md#measure-storybook-startup)
compared packed Core 4.6.1 (`v4.6.1`, Storybook 10.6.10) and Core 5.0.0
(`7a8aa5b`, Storybook 11.1.0). Both used Node 26.15.1 and npm 12.2.3 on
the same Apple M2 Max with 12 CPU cores and 64 GiB of memory, running
macOS 27.2.1 on arm64.

Each cell shows median **manager / preview / wall to ready** in milliseconds,
rounded to the nearest millisecond. The runner discarded one priming start
per case, then measured five warm and three cold starts. It cleared the
Storybook and Vite application caches before each cold start. The operating
system's file cache stayed warm. Wall time starts at process launch and
ends at Storybook's readiness line, before browser rendering.

| Project                     |   Core 4.6.1 warm |    Core 5 warm |   Core 4.6.1 cold |    Core 5 cold |
| --------------------------- | ----------------: | -------------: | ----------------: | -------------: |
| Mixed Storybook             |   94 / 81 / 1,001 |  82 / 59 / 747 |  101 / 83 / 1,055 |  81 / 59 / 745 |
| Large Twig Storybook        |   90 / 90 / 1,006 |  79 / 65 / 752 |     84 / 88 / 997 |  74 / 64 / 737 |
| NASWA from tracked files    | 208 / 100 / 1,153 | 106 / 88 / 816 |  193 / 96 / 1,135 | 101 / 88 / 805 |
| NASWA with generated output | 217 / 102 / 1,169 | 108 / 91 / 823 | 195 / 101 / 1,183 |  91 / 86 / 792 |

The two release fixtures each reached readiness about 250 ms sooner on a
warm start with Core 5. The NASWA cases used isolated copies of the same
theme with Vite 8.4.5 and a matching Storybook CLI and Docs addon on each
side. The generated-output copies also shared the same snapshot of
`dist/` and `components/`.

[Raw samples, medians and ranges for all 24 cases](../scripts/benchmarks/results/5.0.0.json)

### What changed startup time

On the mixed fixture, changing only Core 4's Storybook packages to 11.1.0
brought the warm wall median from 1,001 to 762 ms. Changing only Vite from
8.4.1 to 8.4.5 gave 1,010 ms. The plain React-Vite controls also reached
readiness sooner on Storybook 11.1.0, with a warm wall median of 642 ms
compared with 926 ms on 10.6.10. These comparisons point to the Storybook
upgrade as the largest measured contributor on this machine.

Skipping the skins plugin gave warm medians of 749 ms for mixed and
789 ms for large Twig. The samples show no consistent gain from removing
it. With Storybook's default docgen server enabled, varying
`typescript.reactDocgen` between `false` and `'react-docgen'` moved the
warm preview median by 2 ms in each fixture.
With the server disabled, enabling `react-docgen` in the mixed fixture
raised the preview median from 62 to 146 ms warm and from 63 to 144 ms cold.

### Deferred axe rules

Core 5 initializes axe-core when the preview first requests its rules.
Each pair below compares eager initialization with the shipped deferred
behavior, holding the installation and project files fixed. The benchmark
ends before the browser requests the module.

| Packed Core 5 project       | Warm preview (ms) | Cold preview (ms) | Warm wall to ready (ms) | Cold wall to ready (ms) |
| --------------------------- | ----------------: | ----------------: | ----------------------: | ----------------------: |
| Mixed Storybook             |           75 → 59 |           74 → 59 |               761 → 747 |               762 → 745 |
| Large Twig Storybook        |           82 → 65 |           82 → 64 |               769 → 752 |               761 → 737 |
| NASWA with generated output |          104 → 91 |          105 → 86 |               835 → 823 |               827 → 792 |

### Startup profile

The Core 4 NASWA copy with generated output had the longest warm and
cold wall medians. These separate cold profiles compare its main Node
thread with the tracked copy and both Core 5 generated-output cases.
Each row sums time for the sampled leaf frames in that package or
function.

| Sample (ms)      | Core 4 generated | Core 4 tracked | Core 5 eager | Core 5 deferred |
| ---------------- | ---------------: | -------------: | -----------: | --------------: |
| Storybook        |            251.4 |          232.8 |        108.2 |           107.8 |
| Vite             |             25.5 |           23.3 |         30.2 |            35.8 |
| axe-core         |             13.8 |           12.5 |         11.3 |       0 sampled |
| Node `spawnSync` |            457.5 |          416.3 |        400.6 |           415.2 |
| V8 idle          |             46.6 |           50.2 |         35.3 |            24.9 |

The synchronous process calls can include time waiting for child
processes. Each profile covers one launch. The medians above come from
the unprofiled runs.

## Storybook Accessibility

Core computes the default accessibility rule list in Node when the preview
first requests the rules from Vite. Storybook's accessibility addon loads
the axe engine when it runs a scan. Projects can continue to override
`parameters.a11y` in their preview configuration.

## Storybook Twig Imports

Storybook's Twig resolver eagerly imports compiled Twig modules with `import.meta.glob(..., { eager: true })`, but raw Twig source strings and text asset strings for `source()` are loaded lazily.

This supports:

- `include()` for Twig templates.
- `source()` for raw Twig source, loaded on demand and cached after the first request.
- `source('@assets/...')` for inline text assets, loaded on demand from build-time asset source maps.
- Namespaces derived from `project.emulsify.json`.

Compiled Twig modules stay eager because Storybook stories need synchronous render functions. Raw source loading is deferred because most projects call `source()` for only a small subset of templates and assets. The first render that asks for a lazy raw source may render without that source while the dynamic import resolves; Emulsify then re-renders the Twig story and subsequent renders read the cached string synchronously.

Large projects with many generated, archived, or CMS-only Twig files can still see larger Storybook output from compiled module imports, but lazy raw source loading reduces the retained string heap for templates and text assets that never call `source()`.

For large libraries:

- Keep only active Storybook-rendered Twig files under Storybook source roots.
- Move generated or archived Twig files outside `src/components`, root `./components`, or explicit `variant.structureImplementations` roots when Storybook does not need them.
- Prefer explicit `variant.structureImplementations` roots when a repository has multiple source areas.
- Avoid storing large raw fixtures under Twig roots unless stories need to render or `source()` them.

## Storybook Text Asset Sources

`source('@assets/foo.svg')` first checks a Core-generated build-time asset
source map. That internal map is generated from configured `assets.roots` plus
existing `assets` and `src/assets` directories. SVG, HTML, Twig, CSS,
JavaScript, JSON, TXT, and Markdown files are lazy `?raw` imports.

This removes the common synchronous XHR path for inline assets. A first render that requests a new text asset may render without it while the import resolves; the Storybook Twig renderer re-renders and subsequent reads are synchronous from memory.

The sync-XHR fallback is disabled by default. Its deprecated opt-in is reached
only when the generated module reports no asset-root coverage; it is not a
general fallback for a missing file in an active asset map:

```js
platformAdapter: {
  storybook: {
    allowSyncXhrSource: true,
  },
}
```

That fallback blocks the main thread and is scheduled for removal in a future
major release.

## Storybook CSS Loading

Storybook eagerly imports CSS from the selected render path by default so component styles are available in the iframe. `none` and `wordpress` projects load compiled CSS from `dist/**/*.css`. Drupal projects that mirror component output load component CSS from `components/**/*.css` and shared compiled CSS from `dist/**/*.css` excluding `dist/components/**/*.css`, because `dist/components` and root `components` represent the same component CSS through different paths.

The eager glob performs the CSS imports directly; no runtime iteration is needed after the glob runs.

If the selected import fails, the preview logs one `[emulsify]` error in the
browser console with the loader (`components` or `dist`) and the original error
message. Storybook can still render the story.

Projects with very large CSS libraries can opt out and import CSS from their own Storybook preview override:

```js
export const parameters = {
  emulsify: {
    loadAllCSS: false,
  },
};
```

When `emulsify.loadAllCSS` is false, Emulsify skips the eager CSS glob entirely.

## Tailwind Scanning

Tailwind CSS v4 can scan project sources automatically, but explicit `@source` lines make Emulsify structures easier to reason about:

```css
@import 'tailwindcss';

@source "../components";
@source "../../components";
@source "../foundation";
@source "../layout";
@source "../tokens";
```

Use only the roots your project actually uses. Do not point Tailwind at `dist/`, `.out/`, `node_modules/`, generated fixture output, or archived templates.

## Copied Files Versus Compiled Files

Emulsify Core compiles JavaScript and Sass/CSS entries. It copies Twig templates, component metadata, and static component assets.

Copied files are intentionally not transformed by Vite. This keeps CMS-facing templates and metadata predictable and avoids unnecessary build work. The copy pass uses the normalized project structure model so copied files land beside the matching compiled output.

## Validation Commands

Use these commands to compare release-readiness behavior:

```sh
npm run fixtures:release
```

Release fixtures live under `.github/fixtures/release/`. They are repository
development assets for CI and local validation, and are not included in the npm
package installed by consuming projects.

Run one fixture when debugging a specific project shape:

```sh
npm run fixtures:release -- --fixture mixed-storybook
npm run fixtures:release -- --fixture large-twig-storybook
```

List available fixtures:

```sh
npm run fixtures:release:list
```

The `large-twig-storybook` fixture reports Storybook build time, total output
size, total JavaScript size, fixture-owned JavaScript size, and generated Twig
component count. Build timing is trend data for comparison under equivalent
conditions; it has no fixed pass/fail duration budget.

There is a separate enforced byte ceiling in
[`scripts/release-fixtures.js`](../scripts/release-fixtures.js): fixture-owned
JavaScript must total **less than 182,329 bytes**. The ceiling is exclusive, so
182,329 bytes fails. It applies only to the fixture's `_content-*`, `gallery-*`,
`gallery.stories-*`, and `item-*` JavaScript chunks under `storybook-assets/`,
not all Storybook manager/runtime chunks or the total output size. Changing
this byte limit is a fixture policy change; it is not a timing result.
