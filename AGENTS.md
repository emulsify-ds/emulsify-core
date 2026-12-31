# Emulsify Core agent instructions

`@emulsify/core` provides shared Vite builds and Storybook tooling for Emulsify
starters and themes.

## Local checks

Use `nvm use` to select the version pinned in [`.nvmrc`](.nvmrc). An
unsupported Node version fails the shared version check, and npm installs
enforce [the package engine range](package.json) through [`.npmrc`](.npmrc).
Check `npm --version` against `packageManager` in `package.json` after
switching Node. Install the locked tree with `npm ci`. Use `npm install` for
intentional dependency changes because it can rewrite the lockfile.

Run a focused test while iterating. Use an actual test path from the
[check selection table](docs/contributing.md#choosing-checks).

```sh
npx jest --config ./config/jest.config.js --no-coverage src/storybook/preview-parameters.test.js
```

Run the full Jest suite with coverage and the repository lint checks before
reporting a change.

```sh
npm test
npm run lint
```

## Change boundaries

- Use only Emulsify projects or invented projects for benchmarks, examples,
  and fixtures. Exclude private repository links and any names, site addresses,
  or screenshots that identify a client project.
- Follow the [5.x compatibility rule](docs/version-evolution.md#compatibility-within-5x)
  for shipped code. Add new runtime files to `package.json#files`.
- Ask the maintainer before changing public exports, CLI flags or JSON output,
  Node or peer floors, dependency majors, release or CI settings, or fixture
  names, unless the current task already authorizes it.
- Commit types determine release versions. Keep the Git hooks active.
- Leave `package.json`'s `version` to release automation. Do not hand-edit
  [generated output or evidence](docs/agents/workflow-facts.md#generated-and-oversized-files).
- Search by key or symbol before opening large files. Use targeted reads in
  `package-lock.json`, `docs/security/4.5.0/consumer-package-lock.json`,
  `docs/security/5.0.0/consumer-package-lock.json`,
  `scripts/benchmarks/results/4.5.0.json`, `scripts/benchmarks/results/5.0.0.json`,
  `config/vite/plugins/reporter/render.js`,
  and `config/vite/plugins/twig/twig-module.js` and its tests.
- For a behavioral fix, record the exact regression check and its before and
  after results.

## Context pointers

- Use the [architecture guide](docs/architecture.md) to trace build plugins,
  project overrides, Storybook, audit checks and their tests.
- Workflow facts: Read [the workflow facts](docs/agents/workflow-facts.md)
  before debugging, implementing, reviewing, or releasing a change.
- Contributing: Read [the contributing guide](docs/contributing.md) before
  branching, committing, or choosing which checks to run.
- Docs: Read [the docs index](docs/README.md) before changing documented
  behavior, and update the doc it names.
- Releases: Read [Release Verification](docs/release.md) and
  [Release Pull Request Review](docs/release-review.md) before preparing or
  reviewing a pull request into `main`.
