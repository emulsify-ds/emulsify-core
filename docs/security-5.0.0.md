# 5.0.0 Dependency Security Review

## December 22, 2026 recheck

With Node.js 26.15.0 and npm 12.2.3, `npm audit --omit=dev` exited 1 in
both installs of [Core 5.0.0](https://github.com/emulsify-ds/emulsify-core/commit/c7958f4c6bf0170559fae27b5c4e3a4de0e49eb7).
Counts include affected parent packages.

| Install                                    | Moderate | High | Distinct advisories |
| ------------------------------------------ | -------: | ---: | ------------------: |
| Core lockfile after `npm ci`               |       21 |    2 |                   5 |
| Fresh project with only the packed tarball |       22 |    0 |                   4 |

The two high entries trace to [one parse5 advisory](https://github.com/advisories/GHSA-wp8c-jm64-5g84).
Core locks `@jest/environment-jsdom-abstract` → `@types/jsdom@21.1.7` →
`parse5@7.3.0`. The fresh project resolved `@types/jsdom@30.0.0` and
`parse5@8.1.1`. Refreshing `@types/jsdom` in an isolated copy of the lockfile
cleared both high entries. The committed lockfile still needs this update.

Both installs report four moderate advisories through the [Jest, Istanbul
and Twig paths](#remaining-dependency-paths) below. The fifth advisory in
the December 16 reports, [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g),
now covers only `glob` versions from 14.0.0 through 14.0.5. Neither install
uses that range.

The existing consumer exceptions cover the reviewed build and test usage.
They do not cover the high findings or meet the goal of a clean audit.
The current upstream ranges still exclude the patched `glob` and
`minimatch` versions on the affected paths. Recheck both installs when
compatible releases are available.

## December 16, 2026 archived review

Reviewed with Node.js 26.15.0 and npm 12.2.3. A fresh
consumer of packed Core 5.0.0 reported **22 moderate package entries from
five advisories**. Neither audit reported any low, high or critical entries.
npm counts affected parents, including Core itself, alongside the packages
named in the advisories.

## Consumer verification

| Packed Core                                 | Full tree                                         | With `--omit=dev`                                          | Distinct advisories |
| ------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------- | ------------------- |
| Before removing the Sass plugin (`a327974`) | 23 moderate                                       | 23 moderate                                                | 5                   |
| After removal (`d5d220c`)                   | [22 moderate](security/5.0.0/consumer-audit.json) | [22 moderate](security/5.0.0/consumer-audit-omit-dev.json) | 5                   |

The [consumer manifest](security/5.0.0/consumer-package.json) declares the
Core tarball as its only dependency. Core supplies test and build tools as
dependencies, so omitting dev dependencies leaves those tools in the tree.
The [consumer lockfile](security/5.0.0/consumer-package-lock.json) records a
fresh resolution without overrides. The [assessment](security/5.0.0/assessment.json)
records the source commit, tarball integrity, runtime versions, SHA-256 of
the archived lockfile and both npm exit codes. Both audits exited 1. The
policy check passed because the five advisories matched current exceptions.

This review covers the default toolchain in a project that controls its
checkout, configuration and dependencies. The affected copies run in local
or CI tooling. Core's default theme build does not bundle them in the site's
CSS or JavaScript. A build that processes untrusted repositories, paths or
configuration needs its own review. Core's contributor install and existing
theme lockfiles can also produce different audit results.

## Change in Core

`@mlnop/vite-plugin-sass-glob-import@6.2.0` pulled in `glob@13.0.7` and
`minimatch@10.2.6`. The [Core transform](../config/vite/plugins/sass-glob-import.js)
uses Core's existing `glob` 15 dependency and expands Sass glob rules in one
pass. The reviewed consumer resolved `glob@15.0.5` and `minimatch@11.0.13`
on this path. Both the modern `@use` and legacy `@import` cases in
`no-platform-src-components` built successfully. The two packed builds
produced byte-identical `base.css` and `card.css`.

Removing the plugin eliminated one affected parent. Other tools still
require the affected majors. [npm only applies overrides from the root project](https://docs.npmjs.com/cli/v12/configuring-npm/package-json/#overrides),
so adding overrides to Core would leave consumer installs unchanged.

## Remaining dependency paths

- `jest@30.5.2` reaches `jest-config`, `jest-runtime` and
  `@jest/reporters` at 30.5.2. Each resolves `glob@13.0.7` and, through
  it, `minimatch@10.2.6`. These calls expand project paths, look for
  sibling files or evaluate coverage thresholds.
- Jest loads **Istanbul** through `babel-jest`, `babel-plugin-istanbul@8.0.0`
  and `test-exclude@7.0.2`. The latter installs `glob@10.5.0` with
  `minimatch@9.0.9` and directly requires `minimatch@10.2.6`. The Babel
  plugin asks whether to instrument a file. It does not invoke
  `test-exclude`'s directory walk on that path.
- Core and the `@forumone/twig-drupal-filters@4.0.7` peer use
  `twig@3.0.0`. Separately, `@vituum/vite-plugin-twig@2.0.1` requests
  `twig@^2.0` and installs 2.0.0. Both Twig versions require
  `minimatch@10.2.6` for their command-line compiler. Core renders templates
  through Twig's JavaScript API without invoking that compiler.

## Accepted risk and expiry

The [allowlist](../.github/security/audit-allowlist.json) assigns all five
moderate entries to **Emulsify Core maintainers** through **March 31, 2027**
(UTC). Review each entry when its upstream changes or before expiry.
These exceptions cover the consumer check only.

| Advisory                                                                               | Exposure in the reviewed tree                                                                                                                                                                                                                 | What clears this advisory                                                                           |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) · `glob`      | A cancelled walk can keep doing filesystem work. Istanbul's 10.5.0 is affected. The reviewed path does not use an AbortSignal to limit traversal.                                                                                             | Istanbul needs a patched `glob`, such as 13.0.7 or 14.0.2. Jest's 13.0.7 already contains this fix. |
| [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c) · `glob`      | Excessive brace expansion in an attacker-controlled ignore pattern can consume CPU. Jest's 13.0.7 is affected, but the inspected Jest calls do not pass ignore patterns.                                                                      | Jest needs `glob` 14.0.6 or later.                                                                  |
| [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) · `glob`      | Braces in the working directory or root can cause an absolute ignore pattern to miss files. This can happen in a trusted checkout. Neither the Jest nor Istanbul path uses such exclusions as an access control.                              | The revised range excludes both paths. Avoid 14.0.0 through 14.0.5 when upgrading.                  |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) · `minimatch` | A crafted pattern can exhaust resources at optimization level 2 or higher. The risk concerns test and coverage patterns supplied through the checkout. Twig's CLI matcher is outside the default build.                                       | Update affected Jest, Istanbul and Twig paths to `minimatch` 11.0.1 or later, or drop it.           |
| [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) · `minimatch` | `escape()` can produce a pattern that matches more or fewer files than intended, even for a trusted literal. Core does not use escaped user input to authorize file access. The same Jest, Istanbul and Twig paths install affected versions. | Update all copies on those paths to `minimatch` 11.0.8 or later, or drop it.                        |

To clear the remaining moderate advisories, watch [Jest](https://github.com/jestjs/jest/releases)
and [Istanbul's test-exclude](https://github.com/istanbuljs/test-exclude/releases)
for compatible releases that resolve `glob` 14.0.6+ and `minimatch` 11.0.8+
throughout their trees. [Twig.js commit d40e17f](https://github.com/twigjs/twig.js/commit/d40e17f8ed7fd2037096855148797be12e5153a1)
removed `minimatch` on the development branch. Core needs a
[Twig.js release](https://github.com/twigjs/twig.js/releases) containing
that change. [Vituum](https://github.com/vituum/vite-plugin-twig/releases)
also needs to accept that fixed Twig 3 release so its separate Twig 2
dependency can disappear.

## Reproduce the review

From a clean Core checkout with the [pinned toolchain](contributing.md#set-up-the-repository),
run the following commands with npm registry access.

```sh
nvm use
npm ci
npm run security:consumer-audit
```

The command packs Core and installs the tarball with scripts disabled in a
new temporary project. It runs `npm audit --json` and
`npm audit --omit=dev --json`, refreshes the five files under
`docs/security/5.0.0/` for this version and removes the temporary project.
A new resolution can change the counts. Compare the reports and lockfile
before committing updated evidence. `npm run audit` checks project readiness
and serves a different purpose.

The check fails on any high or critical finding, an unreviewed low or
moderate advisory, or an expired entry, including one that no longer matches.
It lists exceptions absent from both reports for removal. The
[workflow](../.github/workflows/security-audit.yml) runs weekly, on manual
dispatch and on pull requests that change the root `package.json` or
`package-lock.json`,
`.github/security/**` or `scripts/security/**`. It uploads the current run's
evidence when available, including on a policy failure.
