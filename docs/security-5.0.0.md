# 5.0.0 Dependency Security Review

## December 31, 2026 consumer check

Both packed consumer audits reported 21 moderate entries and no high or
critical entries. The underlying findings include five moderate advisories
and one new [low-severity glob advisory](https://github.com/advisories/GHSA-w4g8-mp59-hhc3).
npm groups the new finding under the existing moderate `glob` entry.

In `glob` 9.2.0 through 15.0.13, a literal path prefix can bypass a
custom `childrenIgnored()` check. The reviewed Jest calls pass no ignore
option. Istanbul's Babel plugin calls `shouldInstrument()` on individual
files. Neither path uses that callback to restrict access to directories.
Core uses `glob` 15.0.20. Jest and Istanbul's `test-exclude` need upstream
changes to accept the fix in 15.0.14.

## December 30, 2026 dependency cleanup

**The packed consumer has no high or critical findings.** GitHub added a
fifth moderate advisory,
[GHSA-ph72-6qx5-m2gq](https://github.com/advisories/GHSA-ph72-6qx5-m2gq),
to its database on December 30. Both the baseline and the refreshed
package resolve affected versions of `glob`. The maintainers accepted
the [remaining risk](#accepted-risk-and-expiry) through March 31, 2027.

These counts compare the integration branch at `9a4a8d3` with the cleanup
on Node.js 26.15.1 and npm 12.2.3. npm counts affected parent packages
as well as the packages with advisories. All rows had zero critical entries.

| Install and command                           | Moderate before | High before | Moderate after | High after |
| --------------------------------------------- | --------------: | ----------: | -------------: | ---------: |
| Fresh packed consumer, `npm audit`            |              22 |           0 |             21 |          0 |
| Fresh packed consumer, `npm audit --omit=dev` |              22 |           0 |             21 |          0 |
| Core lockfile, `npm audit --omit=dev`         |              21 |           1 |             20 |          0 |
| Core lockfile, `npm audit`                    |              51 |           5 |             50 |          4 |

Removing `@vituum/vite-plugin-twig` removed Twig 2 and one affected
parent. Removing `babel-preset-minify` also removed its plugin tree.
The lockfile update moved `ws` from 8.23.1 to 8.23.4, clearing
[GHSA-rx28-c24h-x234](https://github.com/advisories/GHSA-rx28-c24h-x234)
and [GHSA-w7p6-25gg-jppr](https://github.com/advisories/GHSA-w7p6-25gg-jppr).
Fresh consumers already resolved a patched `ws`.

### Glob file matching

The advisory affects `glob` 10.4.0 through 15.0.4 when a caller sets
`includeChildMatches: false`. Directory names containing glob syntax can
change which files a walk returns. Core's own `glob` is 15.0.20. Jest and
Istanbul still install 13.0.7 and 10.5.0 respectively. Their inspected
calls leave the option at its default of `true`. The exception covers
these test and coverage tools in a project that controls its checkout.

The first fixed release, 15.0.5, falls outside both parents' ranges.
Recheck the [dependency paths](#remaining-dependency-paths) when Jest and
Istanbul accept a fixed version or drop the dependency. Remove the exception
once both paths are clear. Core applies no override or runtime patch.

## Release candidate on December 22, 2026

At the earlier review, the clean candidate
`4848506` used Node.js 26.15.1 and npm 12.2.3. The Core lockfile had 21
moderate entries with dev dependencies omitted. The full audit had 32
moderate and four high entries. Both fresh consumer audits reported 22
moderate entries, zero high and zero critical. The four exceptions covered
those findings at the time. The [verification record](releases/5.0.0-verification.md)
identifies the package and the remaining release decisions.

## Earlier December 22 lockfile review

With Node.js 26.15.0 and npm 12.2.3, the lockfile update cleared both high
entries in Core. Four moderate advisories remained in Core and the packed
consumer. npm counts affected parents as well as the packages named in the
advisories. The consumer count includes Core itself.

| `npm audit --omit=dev`                        | Moderate | High | Distinct advisories |
| --------------------------------------------- | -------: | ---: | ------------------: |
| Core before the lockfile update               |       21 |    2 |                   5 |
| Core after `npm ci` with the updated lockfile |       21 |    0 |                   4 |
| Fresh consumer before and after the update    |       22 |    0 |                   4 |

### What changed

The two high entries came from [one parse5 advisory](https://github.com/advisories/GHSA-wp8c-jm64-5g84).
`@jest/environment-jsdom-abstract@30.5.2` accepts any version of its
`@types/jsdom` peer. The old lockfile selected `21.1.7`, which required
`parse5@^7.0.0` and resolved `7.3.0`. Running
`npm update --package-lock-only --ignore-scripts @types/jsdom` selected
`@types/jsdom@30.0.0` and `parse5@8.1.1`, the same versions a fresh
consumer already installed. Core's manifest and packed files did not change.

[GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g)
appeared in the [December 16 review](https://github.com/emulsify-ds/emulsify-core/blob/06362ed57fceec34226b7d67d2e6bce64826ec64/docs/security-5.0.0.md).
Its revised range covers only `glob` 14.0.0 through 14.0.5. Neither install
uses that range, so the unused exception was removed.

## Consumer verification

The [consumer manifest](security/5.0.0/consumer-package.json) declares the
Core tarball as its only dependency. Core supplies build and test tools as
dependencies. Both the [full audit](security/5.0.0/consumer-audit.json) and
[production audit](security/5.0.0/consumer-audit-omit-dev.json) reported
21 moderate entries and exited 1. The consumer check accepts the five
moderate advisories and the [low-severity glob finding](#december-31-2026-consumer-check)
under the [time-limited exceptions](#accepted-risk-and-expiry).

The [assessment](security/5.0.0/assessment.json) records the clean source
commit, runtime versions, tarball integrity and SHA-256 of the
[consumer lockfile](security/5.0.0/consumer-package-lock.json). The current evidence supersedes the
[earlier lockfile-only assessment](https://github.com/emulsify-ds/emulsify-core/blob/903a23fc82a531ad0d59ba4436e4285e502009c2/docs/security/5.0.0/assessment.json). [npm only applies overrides from the root project](https://docs.npmjs.com/cli/v12/configuring-npm/package-json/#overrides),
so an override in Core would leave consumer installs unchanged.

This review covers the default toolchain in a project that controls its
checkout, configuration and dependencies. The affected copies run in local
or CI tooling. Core's default theme build does not bundle them in the site's
CSS or JavaScript. A build that processes untrusted repositories, paths or
configuration needs its own review. Core's contributor install and existing
theme lockfiles can also produce different audit results.

## Contributor tooling

The four high entries in the full Core audit are confined to contributor
tooling. The pinned `npm@12.2.3` bundles `init-package-json` →
[`promzard@4.0.0`](https://github.com/advisories/GHSA-fc4x-77cm-c82f)
and [`tar@7.5.22`](https://github.com/advisories/GHSA-9239-v992-p74f).
Its bundled `glob`, `minimatch` and `postcss-selector-parser` also
contribute moderate entries. These findings are outside the consumer
exceptions. Recheck the bundled tree when updating npm.

## Remaining dependency paths

A registry check on December 30 found no stable upgrade within these ranges.
The affected paths need releases that accept patched versions or drop the
affected packages.

- `jest@30.5.2` reaches `jest-config`, `jest-runtime` and
  `@jest/reporters` at 30.5.2. Each requires `glob@^13.0.6`. The resolved
  `glob@13.0.7` requires `minimatch@^10.2.2` and installs `10.2.6`.
  These calls expand project paths, look for sibling files or evaluate
  coverage thresholds.
- Jest loads **Istanbul** through `babel-jest`, `babel-plugin-istanbul@8.0.0`
  and its `test-exclude@^7.0.1` dependency. The resolved `test-exclude@7.0.2`
  requires `glob@^10.4.1` and `minimatch@^10.2.2`. It installs `glob@10.5.0`
  with `minimatch@9.0.9` and a direct copy of `minimatch@10.2.6`. The
  Babel plugin asks whether to instrument a file. It does not invoke
  `test-exclude`'s directory walk on that path.
- Core and the `@forumone/twig-drupal-filters@4.0.7` peer use
  one copy of `twig@3.0.0`. Its command-line compiler requires
  `minimatch@^10` and resolves 10.2.6. Core renders templates through
  Twig's JavaScript API without invoking that compiler.

## Accepted risk and expiry

The [allowlist](../.github/security/audit-allowlist.json) assigns all six
advisories to **Emulsify Core maintainers** through **March 31, 2027**
(UTC). Review each entry when its upstream changes or before expiry.
These exceptions cover the consumer check only.

| Advisory                                                                               | Exposure in the reviewed tree                                                                                                                                                                                                                 | What clears this advisory                                                                           |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) · `glob`      | A cancelled walk can keep doing filesystem work. Istanbul's 10.5.0 is affected. The reviewed path does not use an AbortSignal to limit traversal.                                                                                             | Istanbul needs a patched `glob`, such as 13.0.7 or 14.0.2. Jest's 13.0.7 already contains this fix. |
| [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c) · `glob`      | Excessive brace expansion in an attacker-controlled ignore pattern can consume CPU. Jest's 13.0.7 is affected, but the inspected Jest calls do not pass ignore patterns.                                                                      | Jest needs `glob` 14.0.6 or later for this advisory.                                                |
| [GHSA-ph72-6qx5-m2gq](https://github.com/advisories/GHSA-ph72-6qx5-m2gq) · `glob`      | Directory names can alter matching with `includeChildMatches: false`. The reviewed Jest and Istanbul paths leave it enabled.                                                                                                                  | Both paths need `glob` 15.0.5 or later, or must drop it.                                            |
| [GHSA-w4g8-mp59-hhc3](https://github.com/advisories/GHSA-w4g8-mp59-hhc3) · `glob`      | Literal prefixes can bypass a custom `childrenIgnored()` check. The reviewed Jest and Istanbul paths do not use that callback for access control.                                                                                             | Both paths need `glob` 15.0.14 or later, or must drop it.                                           |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) · `minimatch` | A crafted pattern can exhaust resources at optimization level 2 or higher. The risk concerns test and coverage patterns supplied through the checkout. Twig's CLI matcher is outside the default build.                                       | Update affected Jest, Istanbul and Twig paths to `minimatch` 11.0.1 or later, or drop it.           |
| [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) · `minimatch` | `escape()` can produce a pattern that matches more or fewer files than intended, even for a trusted literal. Core does not use escaped user input to authorize file access. The same Jest, Istanbul and Twig paths install affected versions. | Update all copies on those paths to `minimatch` 11.0.8 or later, or drop it.                        |

To clear the remaining advisories, watch [Jest](https://github.com/jestjs/jest/releases)
and [Istanbul's test-exclude](https://github.com/istanbuljs/test-exclude/releases)
for compatible releases that resolve `glob` 15.0.14+ and `minimatch` 11.0.8+
throughout their trees. [Twig.js commit d40e17f](https://github.com/twigjs/twig.js/commit/d40e17f8ed7fd2037096855148797be12e5153a1)
removed `minimatch` on the development branch. Core needs a
[Twig.js release](https://github.com/twigjs/twig.js/releases) containing
that change.

## Previous remediation

The [December 16 change](https://github.com/emulsify-ds/emulsify-core/pull/364)
replaced `@mlnop/vite-plugin-sass-glob-import` with the
[Core transform](../config/vite/plugins/sass-glob-import.js) using
`glob` 15. The `no-platform-src-components` fixture covered both
`@use` and legacy `@import`. Its two packed builds produced byte-identical
`base.css` and `card.css`. Removing the plugin reduced the consumer's
moderate count from 23 to 22. The current consumer resolves
`glob@15.0.20` and `minimatch@11.0.31` for Core's transform.

## Reproduce the review

From a clean Core checkout with the [pinned toolchain](contributing.md#set-up-the-repository),
run the following commands with npm registry access.

```sh
nvm use
npm ci
npm audit
npm audit --omit=dev
npm run security:consumer-audit
```

Both Core audits exit 1 while findings remain. Run the consumer
check separately even when that happens. It packs Core and installs the
tarball with scripts disabled in a new temporary project. It runs
both audits in JSON format, refreshes the five files under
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
