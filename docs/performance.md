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

The [startup benchmark](../scripts/benchmarks/README.md#measure-storybook-startup)
records the Storybook manager and preview times separately from the wall
time to the readiness line. It runs five warm starts and three
application-cache cold starts. The samples use Node 26.15.0 and npm
12.2.3 on the same Apple M2 Max. They end before browser rendering.

These are medians in milliseconds. Each column shows manager, preview,
and wall to ready, in that order.

| Project                     |  Core 4.6.0 warm |    Core 5 warm |  Core 4.6.0 cold |   Core 5 cold |
| --------------------------- | ---------------: | -------------: | ---------------: | ------------: |
| Mixed Storybook             |    90 / 77 / 942 |  76 / 70 / 714 |    88 / 77 / 947 | 76 / 71 / 733 |
| Large Twig Storybook        |    83 / 86 / 938 |  77 / 77 / 727 |    79 / 84 / 959 | 72 / 78 / 728 |
| NASWA with generated output | 208 / 88 / 1,082 | 100 / 95 / 778 | 192 / 87 / 1,062 | 95 / 96 / 772 |

The NASWA comparison used two copies of the same tracked theme and the
same snapshot of its generated assets. Its Core 5 install aligned the
theme's own Storybook CLI and docs addon to 11.0.5. Both copies used
Vite 8.4.2. The small increase in NASWA's reported preview duration
occurred alongside a lower wall time. The maintainer's reported larger
regression did not reproduce on these copies.

The mixed fixture's Storybook-only swap reduced warm wall time from
942 to 711 ms. Its Vite-only swap reached 932 ms. Plain React-Vite with
the same addons reached 780 ms warm on 10.6.10 and 607 ms on 11.0.5.
Disabling Core's skins registration or setting the legacy docgen option
while Storybook's docgen server was enabled made small changes in these
samples. In the mixed fixture's separate legacy mode, enabling
`react-docgen` changed preview from 71 to 154 ms warm and from 71 to 151 ms
cold. The shipped docgen settings are retained. Node was held constant
throughout this comparison.

[Raw samples, medians, and ranges](../scripts/benchmarks/results/5.0.0.json)

### Deferred axe rules

Storybook's Vite setup now initializes axe-core and serializes its rules
when the preview requests the rules module. The plugin reuses that
module for subsequent loads. The ready-time work is smaller while the
preview receives the same rule data.

| Packed Core 5 project       | Warm preview (ms) | Cold preview (ms) | Warm wall to ready (ms) | Cold wall to ready (ms) |
| --------------------------- | ----------------: | ----------------: | ----------------------: | ----------------------: |
| Mixed Storybook             |           70 → 55 |           71 → 54 |               714 → 699 |               733 → 698 |
| Large Twig Storybook        |           77 → 62 |           78 → 61 |               727 → 730 |               728 → 713 |
| NASWA with generated output |           95 → 81 |           96 → 79 |               778 → 754 |               772 → 750 |

The package installs and fixture contents were held fixed across the
before and after runs. The only changed file in the Core archive was
`.storybook/main-vite.js`. The large Twig warm wall median was 3 ms
higher even though its reported preview median fell 15 ms. The benchmark
ends before a browser asks for the deferred rule module.

### Startup profile

The slowest warm case was the Core 4 NASWA copy with generated output.
The slowest cold case was the Core 4 NASWA copy from tracked files.
These are main Node thread samples from separate cold profiled
launches of those cases and the generated-output Core 5 comparison.
Each package receives time from sampled leaf frames in that package.

| Leaf package or boundary    | Core 4 generated (ms) | Core 4 tracked (ms) | Core 5 generated (ms) | Core 5 deferred (ms) |
| --------------------------- | --------------------: | ------------------: | --------------------: | -------------------: |
| Storybook                   |                 185.4 |               194.1 |                 105.2 |                 94.3 |
| Vite                        |                  22.0 |                25.8 |                  33.2 |                 23.4 |
| axe-core                    |                  11.3 |                11.3 |                  11.1 |            0 sampled |
| Node synchronous boundaries |                 525.2 |               523.9 |                 418.1 |                428.2 |
| Native and FFI boundaries   |                  11.2 |                 8.7 |                  15.0 |                 13.6 |
| V8 idle                     |                  39.8 |                43.1 |                  25.3 |                 24.2 |

The boundary samples are elapsed time and can include waiting. About
388–398 ms of the baseline profiles were in synchronous Storybook
package-manager probes before the manager and preview timers. Core 4
also sampled about 98–107 ms waiting for Node's ESM loader worker.
Axe rule construction, including its calls into axe-core, accounted for
about 15 ms of the Core 5 baseline profile. A single profiled launch
helps locate work. The unprofiled samples supply the median comparisons.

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
