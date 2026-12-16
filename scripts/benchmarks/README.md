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

[The Core 5.0.0 results](results/5.0.0.json) use the published Core 4.6.0
package and the integration package at `19d6662`. The projects use the
same `mixed-storybook` and `large-twig-storybook` release fixture sources.
The latter includes the 80 components created by the release fixture
setup. The primary fixture installs use React 19.3.1 and TypeScript 6.0.3.
Core 4 resolves Storybook 10.6.10 and Vite 8.4.1. Core 5 resolves Storybook
11.0.5 and Vite 8.4.2.

To replay the attribution cases, use separate copies of the projects.

- For the Storybook-only control, install the Core 4 tarball and pin
  `storybook`, `@storybook/react`, `@storybook/react-vite`, and the a11y,
  links, and themes addons to 11.0.5 through install overrides. Keep
  Vite at 8.4.1. For the Vite-only control, use the Core 4 baseline and
  pin only Vite to 8.4.2.
- For the skins control, skip `makeStorybookSkinsPlugin(env)` in Core's
  installed `.storybook/main-vite.js`. Keep that edit in the scratch copy.
- In separate Core 5 projects, set `typescript.reactDocgen` to `false`
  and then to `'react-docgen'` through project Storybook overrides. The
  default Storybook 11 docgen server bypasses this builder option when
  TypeScript is available. To compare the legacy builder settings, use
  two otherwise identical mixed fixtures with `features.docgenServer: false`
  and `react-docgen@8.0.4` installed.
- For the plain controls, use React 19.3.1, Vite 8.4.1, TypeScript 6.0.3,
  a typed button story, and `@storybook/react-vite`. Keep a11y, links, and
  themes in both configs. Pin the Storybook packages uniformly to
  either 10.6.10 or 11.0.5.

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
