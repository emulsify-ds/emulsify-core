# Opt-in developer workload benchmarks

These scripts measure story audits, grouped Twig resolution, and real Pa11y
browser scans. They are not part of `npm test` and enforce no wall-clock budgets.
Run them sequentially on an otherwise idle machine. Each script emits JSON with
raw samples, fixture fingerprints, outcomes, and its cache policy.

## Prepare isolated revisions

Install the checkout's dependencies first, then prepare source archives:

```sh
node scripts/benchmarks/prepare.mjs \
  --base a0c08cf1e409138ffd008a882394e5c2001e5bef \
  --head HEAD \
  --output-dir /tmp/emulsify-perf-run
```

The output directory must not exist. The script records the resolved commit
SHAs and environment in `metadata.json`, creates `base` and `head` source
directories, and points both at the checkout's `node_modules`. It leaves the
checkout and Git index untouched. Neither archive contains generated `dist` or
Storybook output. `--head working-tree` additionally applies tracked changes and
records their patch digest; untracked files are excluded.

This is a **source implementation comparison with controlled dependencies**,
not a complete release comparison including dependency changes. Record the
dependency lockfile digest as well as both source SHAs. To investigate dependency
effects separately, prepare independent installations from each revision's
lockfile and pass those source roots directly to the workload scripts.

## Run the workloads

Use the same fixture directories and options for both revisions:

```sh
for revision in base head; do
  node scripts/benchmarks/stories.mjs \
    --source-root "/tmp/emulsify-perf-run/$revision" \
    --fixture-root /tmp/emulsify-perf-run/fixtures/stories \
    --stories 800 --samples 5 \
    > "/tmp/emulsify-perf-run/stories-$revision.json"

  node scripts/benchmarks/resolver.mjs \
    --source-root "/tmp/emulsify-perf-run/$revision" \
    --fixture-root /tmp/emulsify-perf-run/fixtures/resolver \
    --groups 40 --depth 3 --repetitions 100 --samples 7 \
    > "/tmp/emulsify-perf-run/resolver-$revision.json"

  node scripts/benchmarks/a11y.mjs \
    --source-root "/tmp/emulsify-perf-run/$revision" \
    --fixture-root /tmp/emulsify-perf-run/fixtures/a11y \
    --browser-path /absolute/path/to/chromium \
    --stories 8 --samples 5 --caps 1,2,4 \
    > "/tmp/emulsify-perf-run/a11y-$revision.json"
done
```

The accessibility workload requires Chromium and permission to bind loopback
HTTP and launch browsers. Optional `ps` access measures the launched browser
process trees. It uses a deterministic, prewritten iframe instead of rebuilding
Storybook; all selected IDs scan the same content. It measures browser startup,
navigation, scanning, and reporting, not Storybook application rendering.
Older runners that do not support a cap are labeled `unbounded` and run once per
sample, rather than being presented as supporting caps they ignore.

## Measure Storybook startup

Use an isolated project with real installed `node_modules`. Run `nvm use` in
Core first and use its pinned npm. The runner resolves Storybook and, by
default, Core's `.storybook` directory from that installed project.

```sh
node scripts/benchmarks/storybook-startup.mjs \
  --project-root /tmp/core5-fixture \
  --label mixed-storybook/core5 \
  --output /tmp/storybook-startup.json
```

For a plain Storybook project, pass `--config-dir .storybook`. Use unique
labels in the same report to retain each case. Without `--output`, the
runner prints its JSON report to stdout.

One unrecorded start populates the caches. The runner then records five
warm starts and three cold starts. Before each cold start it removes
`node_modules/.cache/storybook` and `node_modules/.cache/vite` in the
isolated project. OS filesystem caches stay warm. The runner listens on
loopback, captures Storybook's manager and preview durations, and stops
the dev server. It records wall time from process launch to that timing
line. Both tested Storybook versions omit the timing line in
`--smoke-test` mode, so these runs use ordinary dev startup without
opening a browser. Wall time measures the reported readiness point.

Use a separate profiled launch to keep profiler overhead out of the
timing samples.

```sh
node scripts/benchmarks/storybook-startup.mjs \
  --project-root /tmp/core5-fixture \
  --profile-dir /tmp/storybook-startup-cpu --profile-only
```

[The Core 5.0.0 results](results/5.0.0.json) cover 24 cases. To repeat
the comparison, run `npm pack --ignore-scripts` in clean source trees of
`v4.6.1` and `7a8aa5b`. Install each archive in isolated copies of the
`mixed-storybook` and `large-twig-storybook` fixtures from `7a8aa5b`.
Run the [large fixture setup](../release-fixtures.js) to generate all 80
components before timing. Use Node 26.15.1, npm 12.2.3, React and React DOM
19.3.1 and TypeScript 6.0.3 throughout. Pin Vite to 8.4.1 for Core 4 and
8.4.5 for Core 5. The archives resolve Storybook 10.6.10 and 11.1.0,
respectively.

Use a separate scratch project for each case. The `core4` and `core5`
labels use the packages as shipped. The remaining labels isolate changes
to the same fixtures.

- For `core4-sb11`, override `storybook`, `@storybook/react`,
  `@storybook/react-vite` and the a11y, links and themes addons to 11.1.0.
  Keep Vite at 8.4.1. For `mixed-storybook/core4-vite845`, change only
  Vite to 8.4.5.
- For `core5-no-skins`, skip the `makeStorybookSkinsPlugin(env)` call
  in the installed `.storybook/main-vite.js`.
- For `core5-docgen-off` and `core5-docgen-react`, set
  `typescript.reactDocgen` to `false` and `'react-docgen'`, respectively,
  in the project's `config/emulsify-core/storybook/main.js` default export.
  Storybook's default docgen server bypasses that builder option. Repeat
  the mixed pair with `features.docgenServer: false` and
  `react-docgen@8.0.4` installed for the two `core5-docgen-legacy-*` cases.
- The plain React-Vite controls use the same typed button story, Vite
  8.4.1, and the same Storybook packages and addons as `core4-sb11`. Pin
  the Storybook packages uniformly to 10.6.10 or 11.1.0 and omit Core.
- The additional NASWA cases require access to that theme. Copy the
  tracked theme into scratch projects, then add the same snapshot of
  `components/` and `dist/` to the `naswa-generated` copies only.
  Pin Vite to 8.4.5 on both sides. Match the project's Storybook CLI
  and Docs addon to each archive's Storybook version.
- The current `core5` baseline already defers axe rule creation. To
  measure eager initialization in both fixtures and the generated
  theme, replace only the scratch installation's
  `.storybook/main-vite.js` with the one from `19d6662`. Its only
  difference from `7a8aa5b` is the axe rules plugin. Those runs are
  labeled `core5-eager-axe`.

## Interpret the results

- Compare medians and variation across all samples, retaining failed samples.
  Do not select the fastest run. Report repeated batches if scheduler or thermal
  noise is large. The accessibility script rotates cap order between rounds.
- Story `cold` samples run the actual audit CLIs in fresh Node processes. `warm`
  samples call the audit APIs after module loading and a priming pass. These
  measure different boundaries; their difference is not solely a cache benefit.
- Resolver samples separate the first lookup with a fresh grouping-directory
  cache from subsequent warm lookups and retain the whole-pass total. `auditCli`
  measures the combined audit command against a sibling `<fixture-root>-audit`
  fixture with equal numbers of repeated early, late, and missing references.
- OS filesystem caches are not flushed. Fixture preparation warms files before
  timing. An application cache reset is not a cold-disk benchmark.
- Parser, filesystem, path-construction, and grouped-array counters run in
  separate untimed passes. They describe work performed, not heap usage.
- Compare findings hashes and resolved paths before claiming equivalent work.
  A revision that omits findings or cannot resolve grouped components may be
  faster while doing less correct work. The resolver explicitly flags the
  pre-shared-resolver API as noncomparable.
- Browser memory is the sampled sum of RSS across launched Chromium roots and
  descendants, excluding Node. It can double-count shared pages and miss brief
  peaks or reparented processes. It is not PSS or a universal memory estimate.
  Memory sampling has overhead, which is recorded with each sample.
- Neither audit timings nor concurrency limits demonstrate a general Storybook
  or production-build speedup. Keep the accessibility default unchanged unless
  broader resource and reliability evidence supports changing it.

The generated fixtures are benchmark-owned and reject incompatible existing
contents. Keep the output directory to inspect or compare raw samples; remove
that directory when finished.
