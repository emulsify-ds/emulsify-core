# Workflow facts

Run these commands from a Core checkout. In an installed theme or design
system, use [Working with coding agents](../coding-agents.md) instead.

## Toolchain

1. Run `nvm use` from the checkout. Check `node --version` against
   [`.nvmrc`](../../.nvmrc) and `npm --version` against
   [`packageManager`](../../package.json). Switching Node can change npm.
   Follow [setup](../contributing.md#set-up-the-repository) if they differ.
2. Run `npm ci` for the locked tree. It replaces `node_modules/` and runs
   `prepare` to install Husky. The registry or a populated cache is needed.
   [Engine enforcement](../../.npmrc) can stop the install before tests run.
   Core 5 supports Node.js 26.13.0 or later. [CI](../../.github/workflows/lint.yml)
   checks both the floor and the contributor pin.
3. For an intentional dependency change, use `npm install` and inspect the
   manifest and lockfile diff. The [install policy test](../../scripts/install-script-policy.test.js)
   checks version-specific script approvals. Avoid editing the lockfile by hand.

## Checks

Choose a focused check from the [contributing guide](../contributing.md#choosing-checks).
Run full coverage and lint before handing off a change.

| Command                                                                                            | What to expect                                                                                                         |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `npx jest --config ./config/jest.config.js --no-coverage src/storybook/preview-parameters.test.js` | Runs a single suite during development. Substitute a real file from the check table.                                   |
| `npm test`                                                                                         | Runs Jest with coverage thresholds and writes `.coverage/`. Some integration tests start local servers.                |
| `npm run lint`                                                                                     | Checks ESLint and Prettier. `npm run format` writes changes.                                                           |
| `npm run storybook-build`                                                                          | Builds the repository Storybook into `.out/`.                                                                          |
| `node scripts/test-storybook-manager.js`                                                           | Serves that build and checks the manager in Chrome. Rebuild first after changing Storybook.                            |
| `npm run pack:dry-run`                                                                             | Reports npm's file inventory and package sizes without running pack scripts.                                           |
| `npm run smoke:pack`                                                                               | Packs and installs Core in a temporary consumer, exercises imports and CLIs, and builds Storybook.                     |
| `npm run release:analyze`                                                                          | Predicts the release and checks version parity using Git history, release tags and `origin/main`. It does not publish. |

## Fixtures

List current names with `npm run fixtures:release -- --list` and
`npm run fixtures:consumer -- --list`. Run one or both suites without
arguments to exercise every case.

- [Release fixtures](../release.md#release-fixtures) use checkout dependencies.
  `npm run fixtures:release -- --fixture mixed-storybook` checks multiple
  authoring models and verifies rendering in a browser.
- [Packed consumers](../dependency-contract.md#executable-consumer-fixtures)
  install the tarball in fresh temporary projects. They require registry
  access or a populated cache. `npm run fixtures:consumer -- --fixture none`
  checks a small theme. Use `--fixture tool-customization` for the extension
  examples and `--fixture mixed-storybook --react 19` to isolate one peer.
  A local import can pass while the installed package is missing a file.

## Browser checks

The manager check, the mixed release fixture and the packed
`twig-browser-modules` and `tool-customization` consumers use Puppeteer.
The `whisk-drupal` and `tool-customization` consumers run Pa11y. Browser
checks need an executable and permission to bind a loopback HTTP server.
Building Storybook alone does not test browser rendering.

With Chrome already installed, set `PUPPETEER_EXECUTABLE_PATH` to its
absolute executable path and `PUPPETEER_SKIP_DOWNLOAD=true` before installing.
Keep the executable path set while testing. Skipping the download alone can
leave Puppeteer without a browser.

## Packaging

Check [`package.json`](../../package.json) in three places. `files` includes
the paths that ship, `exports` maps public imports and `bin` registers commands.
Keep exclusions below the patterns they narrow. [Package tests](../../scripts/package-files.test.js)
use npm's actual manifest. Run the dry run and smoke test after changes to
shipped files, exports or runtime dependencies.

## Git workflow and releases

- Use `develop` for ordinary contributions and the designated integration
  branch for a staged release. Husky runs repository lint before each commit
  and checks the commit message. Keep both hooks enabled.
- The [shared analyzer](../../config/release-analysis.cjs) normally treats
  `feat` as minor and `fix` or `perf` as patch. A title such as
  `feat(api)!: replace an entry point` or a `BREAKING CHANGE:` footer signals
  a major. Note keywords are case-sensitive. Follow the
  [merge and squash rules](../release.md#release-calculation).
- For release verification, run `npm ci` in a clean checkout, then
  `npm run release:verify`. The [verifier](../../scripts/release-evidence.js)
  checks Node, lint, Jest, Storybook build and manager, release and consumer
  fixtures, pack inventory, smoke and release analysis. It stops at the first
  failure. Save the [evidence](../release.md#generated-evidence-for-the-checked-revision)
  before another run replaces `.release-evidence/report.json`.
- Leave version writes to [the develop workflow](../../.github/workflows/develop-version-bump.yml).
  A push to `main` can trigger [publication after validation](../release.md#validated-main-publication).
  Local verification creates no tag or release.

## Downstream projects

Emulsify CLI scaffolds projects. Whisk in Emulsify Drupal relies on npm's
[flat install layout](../dependency-contract.md#installer-assumption) for
its build tools. Core also provides a local `emulsify` binary. Check the [consumer contract](../../config/consumer-contract.json)
for the scripts and outputs each fixture covers. Include Emulsify UI Kit in
[downstream dependency reviews](../dependency-contract.md#changing-the-contract).

## Generated and oversized files

Vite writes `dist/`. Drupal SDC projects can also generate `./components/`.
Check the [output matrix](../project-structure.md#output-path-matrix) first.
Some projects author files in that directory. Rebuild generated output from
source and keep local output, coverage and release evidence out of commits.

Use the [benchmark commands](../../scripts/benchmarks/README.md) and the
[Core 5 security review procedure](../security-5.0.0.md#reproduce-the-review)
only for an intended evidence refresh. In particular,
`npm run security:consumer-audit` installs a packed consumer, contacts the
registry and rewrites tracked evidence under `docs/security/<version>/`.
`npm run audit` checks project configuration and migration issues.
Search the [large files](../../AGENTS.md#change-boundaries) by key or symbol.
