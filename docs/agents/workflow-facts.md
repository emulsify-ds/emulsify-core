# Workflow Facts

The measurements below are from December 8, 2026, on macOS 27.2.1 arm64 with
Node 24.18.0, npm 12.0.2, a populated npm cache, and an existing Chrome
executable. The timings are elapsed samples, without a time budget. (source: `sw_vers`, `uname -m`,
`nvm use`, `npm --version`, and the timed commands below)

## Toolchain

- For Core 5, contributors use Node 26.15.0 from `.nvmrc` and npm 12.2.3 from
  `package.json#packageManager`. CI tests both Node 26.13.0 and the contributor
  pin. npm enforces engines during install. The release verifier invokes the
  script version check as its first step. (source: [`.nvmrc`](../../.nvmrc),
  [`package.json`](../../package.json), [`.npmrc`](../../.npmrc),
  [`lint.yml`](../../.github/workflows/lint.yml),
  [`release-evidence.js`](../../scripts/release-evidence.js))
- The December 8 measurements used npm 12.0.2 and a version 3 lockfile. The install-script policy names
  exact package versions and tests them against the lockfile. A fresh
  install can need access to the npm registry and a Chrome download.
  (source: `npm --version`, [package-lock.json:1–5](../../package-lock.json),
  [package.json:280–286](../../package.json),
  [install-script-policy.test.js:64–75](../../scripts/install-script-policy.test.js),
  [dependency-contract.md](../dependency-contract.md#installer-assumption),
  [managed-browser evidence](../security/4.5.0/README.md#verify-the-optional-managed-browser-path))

## Checks

Use the [contributing guide](../contributing.md) to choose checks. These samples
record what ran, including the install and browser needs.

| Command and scope                                                                                                           |     Elapsed | Network and browser                                                |
| --------------------------------------------------------------------------------------------------------------------------- | ----------: | ------------------------------------------------------------------ |
| Locked install (source: `npm ci`)                                                                                           |      6.77 s | Registry access enabled, existing Chrome                           |
| ESLint and Prettier (source: `npm run lint`)                                                                                |      7.93 s | Local dependencies, no browser                                     |
| Full Jest with coverage, 1,771 tests (source: `npm test`)                                                                   |     12.43 s | Local dependencies, no browser                                     |
| One unit suite (source: `npx jest --config ./config/jest.config.js --no-coverage src/storybook/preview-parameters.test.js`) |      0.97 s | Installed Jest, no browser                                         |
| Focused release fixture (source: `npm run fixtures:release -- --fixture mixed-storybook`)                                   |      6.25 s | Local dependencies and loopback, existing Chrome                   |
| Focused packed consumer (source: `npm run fixtures:consumer -- --fixture none`)                                             |     22.82 s | npm install uses registry or cache, no browser launch or download  |
| Fixture discovery only (source: `npm run fixtures:release -- --list`, `npm run fixtures:consumer -- --list`)                | 0.24 s each | Local dependencies, no browser                                     |
| Tarball file inventory (source: `npm run pack:dry-run`)                                                                     |      0.83 s | Local files, no browser                                            |
| Extracted-package smoke (source: `npm run smoke:pack`)                                                                      |     17.02 s | npm install uses registry or cache, no browser launch or download  |
| Core Storybook build within the verifier (source: `npm run storybook-build`, `.release-evidence/report.json`)               |      2.62 s | Local dependencies, no browser                                     |
| Non-publishing release calculation (source: `npm run release:analyze`)                                                      |      1.11 s | Local Git refs, no browser                                         |
| Aggregate verification (source: `npm run release:verify`)                                                                   |    160.15 s | Registry/cache for consumer installs, loopback and existing Chrome |

The release verifier stops at the first failure. After the Node check it runs
lint, Jest, the Core Storybook build, the Puppeteer manager check, release
fixtures, consumer fixtures, the pack dry run, pack smoke, and release
analysis, in that order. The timed aggregate and standalone analysis used
the proposed squash title.
(source: [release-evidence.js:24–34, 281–300](../../scripts/release-evidence.js))

## Fixtures

Use [Release Fixtures](../release.md#release-fixtures) and the
[Dependency Contract](../dependency-contract.md#executable-consumer-fixtures)
for what each fixture proves. The release runner uses checkout dependencies.
The consumer runner packs once, installs in a fresh temporary project for each
run, and uses the registry or npm cache. Timings exclude work outside each
fixture, so the rows do not sum to the runner's elapsed time. No browser was
downloaded. (source: [release-fixtures.js:756–782, 844–872](../../scripts/release-fixtures.js),
[consumer-fixtures.js:291–329, 375–405](../../scripts/consumer-fixtures.js),
[consumer-contract.json:2–67](../../config/consumer-contract.json),
`npm run fixtures:release`, `npm run fixtures:consumer`)

| Release fixture                        | Seconds | Consumer run                | Seconds |
| -------------------------------------- | ------: | --------------------------- | ------: |
| `drupal-sdc-src-components`            |    0.53 | `whisk-drupal`              |   33.88 |
| `no-platform-src-components`           |    0.42 | `none`                      |   11.49 |
| `drupal-sdc-non-self-contained-output` |    0.34 | `wordpress-twig`            |   12.18 |
| `non-self-contained-src-assets`        |    0.34 | `mixed-storybook`, React 18 |   12.49 |
| `non-self-contained-custom-asset-root` |    0.34 | `mixed-storybook`, React 19 |   13.04 |
| `asset-rebase-disabled`                |    0.34 | `twig-browser-modules`      |   30.20 |
| `wordpress-src-components`             |    0.40 |                             |         |
| `legacy-components`                    |    0.35 |                             |         |
| `structure-implementations`            |    0.37 |                             |         |
| `mixed-storybook`                      |    6.59 |                             |         |
| `large-twig-storybook`                 |    2.41 |                             |         |
| Full runner                            |   12.74 | Full runner                 |  114.22 |

## Browser checks

- The release `mixed-storybook` and consumer `twig-browser-modules` runs
  launch Chrome through Puppeteer 26.0.0. The packed `whisk-drupal` fixture
  runs Pa11y 10.0.0 with its own Puppeteer 25.19.0. Storybook build checks can
  run without launching a browser. (source:
  [release-fixtures.js:409–436](../../scripts/release-fixtures.js),
  [consumer-contract.json:3–17, 52–60](../../config/consumer-contract.json),
  [a11y.js:392–398](../../scripts/a11y.js),
  [package-lock.json:17413–17414, 17482–17483, 18134–18135](../../package-lock.json))
- Both Puppeteer fixtures run headless and use sandbox flags in CI. These
  samples reused an existing executable with `PUPPETEER_EXECUTABLE_PATH`
  and `PUPPETEER_SKIP_DOWNLOAD=true`. Both recorded Chrome 124.0.6355.0.
  Browser checks need permission to launch a browser and bind a local HTTP
  server. (source:
  [test-custom-element-storybook.js:568–579](../../scripts/test-custom-element-storybook.js),
  [test-twig-browser-modules.js:274–293](../../scripts/test-twig-browser-modules.js),
  `npm run fixtures:release`, `npm run fixtures:consumer`)

## Packaging

- `files` controls which project files are included. `exports` and `bin`
  define the public imports and executable names separately from the file
  inventory. The dry run reports packed paths. The smoke test installs the
  tarball and verifies resolution, public commands, and a Storybook build.
  (source: [package.json:25–29, 38–177, 203–210](../../package.json),
  [smoke-pack.js:337–384](../../scripts/smoke-pack.js),
  [Tarball Smoke Test](../release.md#tarball-smoke-test))

## Releases

- Ordinary `feat` commits select a minor version. `fix` and `perf` select a
  patch. A recognized incompatibility note selects a major. The analyzer
  matches the custom rules first, then the defaults. The note keywords
  include `BREAKING`, so a line starting with that word in a prospective
  merge message can trigger a major. (source:
  [release-analysis.cjs:5–17, 57–65](../../config/release-analysis.cjs),
  `node_modules/@semantic-release/commit-analyzer/lib/default-release-rules.js`)
- See [Release Calculation](../release.md#release-calculation) for the merge
  commit workflow and how a squash title preserves the release type. The
  version-bump workflow opens or updates a PR when the computed package
  version changes. It was inspected in configuration because it writes to
  GitHub. (source: [develop-version-bump.yml:1–6, 30–72](../../.github/workflows/develop-version-bump.yml))
- The publish workflow runs on `main` after validation. Trusted publishing
  uses GitHub's OIDC token, with `NPM_TOKEN` in repository Actions secrets
  for fallback authentication. The workflow supplies `GITHUB_TOKEN` for
  GitHub release operations. Publication and the authenticated dry run were
  inspected only because they require maintainer authorization.
  (source: [publish.yml:1–5, 54–61, 75–106](../../.github/workflows/publish.yml),
  [Validated Main Publication](../release.md#validated-main-publication))

## Git workflow

- GitHub's default branch is `develop`. Recent work used scoped branches
  such as `fix/preview-default-parameters` and
  `feat/reporter-package-files`. (source: `git ls-remote --symref origin HEAD`,
  `git branch -r --list 'origin/fix/*' 'origin/feat/*'`)
- Husky runs repository lint before committing and commitlint on the commit
  message. See [Checks Required By Branch Protection](../release.md#checks-required-by-branch-protection)
  for required contexts, approvals, and up-to-date checks on `develop` and
  `main`. (source: [.husky/pre-commit:1–3](../../.husky/pre-commit),
  [.husky/commit-msg:1–3](../../.husky/commit-msg),
  `gh api repos/emulsify-ds/emulsify-core/branches/develop/protection`,
  `gh api repos/emulsify-ds/emulsify-core/branches/main/protection`)

## Downstream projects

- Whisk in Emulsify Drupal uses Core's tooling through npm's flat layout.
  The consumer contract names the fixture models and expected outputs.
  Emulsify UI Kit is a known consumer to check during dependency review.
  Emulsify CLI scaffolds projects, and an installed Core provides a local CLI
  binary for compatibility. Use the packed fixture and tarball smoke evidence
  when reviewing a release. (source:
  [Dependency Contract](../dependency-contract.md#changing-the-contract),
  [consumer-contract.json:2–73](../../config/consumer-contract.json),
  [README.md:122–152](../../README.md#streamlined-setup-with-emulsify-cli),
  [Tarball Smoke Test](../release.md#tarball-smoke-test))

## Generated and oversized files

- Vite writes project `dist/`, with optional root `components/` mirroring.
  The Core Storybook build writes `.out/` and Jest writes `.coverage/`.
  Regenerate them through their owning checks.
  (source: [output path matrix](../project-structure.md#output-path-matrix),
  [package.json:213–215](../../package.json),
  [jest.config.js:26–35](../../config/jest.config.js),
  [.gitignore:3–10, 24–28](../../.gitignore))
- The [release verifier](../release.md#generated-evidence-for-the-checked-revision)
  writes `.release-evidence/`. For archived JSON under `docs/security/` and
  `scripts/benchmarks/results/`, the
  [benchmark guide](../../scripts/benchmarks/README.md#run-the-workloads)
  and [security assessment procedure](../security/4.5.0/README.md)
  describe how to regenerate their JSON evidence. Those historical recipes
  were inspected only because regenerating the archived results is outside
  this change. (source: [release-evidence.js:250–276](../../scripts/release-evidence.js),
  [benchmark README:1–6, 32–57](../../scripts/benchmarks/README.md),
  [security README:24–43](../security/4.5.0/README.md))
- [Change boundaries](../../AGENTS.md#change-boundaries) lists the large files
  to search by key or symbol. (source: [AGENTS.md](../../AGENTS.md))
