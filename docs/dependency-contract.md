# Dependency Contract

Emulsify Core is a tooling bundle, not only a library imported by application
code. Generated themes such as Whisk intentionally declare one dependency:
`@emulsify/core`. Their npm scripts then call binaries and shared config files
that npm exposes through the flat `node_modules` layout created by the npm
installer.

That makes many entries in `package.json#dependencies` part of Core's public
runtime contract for generated themes. They must stay in `dependencies`, not
`devDependencies`, even when Core's own source appears to use them only from
config files or not at all. Removing one can break a generated theme whose
script resolves the package from the hoisted install.

The machine-readable source for this contract is
`config/consumer-contract.json`. Its `dependencies` object maps each contract
package to the generated-consumer script names that need it, its `notes` object
records why the package is intentionally kept, and its `fixtures` and
`reactMatrix` objects connect that metadata to executable compatibility checks.
The separate `providedBinaries` object records compatibility executables that
Core installs without falsely attributing them to a generated Whisk script.

Core 4.x keeps `@emulsify/cli` as a direct dependency so installing Core
provides the project-local `node_modules/.bin/emulsify` command, matching the
installed behavior of Core 4.2. The packed smoke test installs only Core's
tarball, rejects source-checkout resolution, and proves that
`npx --no-install emulsify --help` runs the CLI supplied by that dependency.
Core's own `emulsify-audit` and `emulsify-audit-twig-stories` package
executables remain separate commands with separate responsibilities.

## What To Declare In A Project

A project using Core's shared tooling under npm needs these entries in its
`package.json`:

- `@emulsify/core`.
- `react` and `react-dom` when the project's own code imports React. Keep both
  on the same supported major, 18 or 19.
- The [optional Storybook Docs pair](#optional-storybook-docs) when the project
  enables the Docs addon.
- Packages the project's own code uses that Core does not provide.

The `dependencies` in [Core's package.json](../package.json) list the tooling
Core provides. For your installed version, check
`node_modules/@emulsify/core/package.json`. npm exposes the shared tooling to
project scripts through its [flat install layout](#installer-assumption).

### Optional Storybook Docs

To enable Docs, install both `@storybook/addon-docs` and `storybook` as
project development dependencies. Pin both to the exact `storybook` version
listed by the installed Core package. The Docs addon's Storybook peer range
can otherwise lead npm to install a second Storybook version.

Run this in the project after installing Core:

```sh
storybook_version=$(node -p "require('@emulsify/core/package.json').dependencies.storybook")
npm install --save-dev --save-exact "storybook@$storybook_version" "@storybook/addon-docs@$storybook_version"
```

Enable Docs in the project's [Storybook main override](extension-points.md#storybook-main-overrides-and-addons).

## Executable Consumer Fixtures

Run every packed-consumer check with:

```sh
npm run fixtures:consumer
```

The runner creates one Core tarball, copies each representative consumer into a
clean temporary project, and installs that tarball with npm's normal installer.
It rejects an installed Core package that is a symlink or resolves into the
source checkout. It also verifies that each contract dependency is available
from the consumer's flat `node_modules`, runs the fixture's finite verification
scripts, checks expected build output and Storybook IDs, and removes the
temporary projects and tarball whether the suite succeeds or fails. Captured
child-process output is printed when a fixture fails.

The checked-in fixtures intentionally contain only the project structure and
scripts needed to preserve the dependency contract:

| Fixture                | Consumer model                                              | Finite checks executed automatically                                                                                                  |
| ---------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `whisk-drupal`         | `emulsify-ds/emulsify-drupal/whisk`                         | `lint-js`, `lint-styles`, `test`, `a11y`, `a11y-wcag22`, `audit`, and `audit:twig-stories`                                            |
| `none`                 | A generated `none` platform theme                           | `build`                                                                                                                               |
| `wordpress-twig`       | `emulsify-ds/emulsify-wordpress/whisk`                      | `build`                                                                                                                               |
| `mixed-storybook`      | A mixed Twig, React, and custom-element Storybook           | `storybook-build` with each supported React version                                                                                   |
| `twig-browser-modules` | A Twig Storybook consumer with `path@0.12.7` hoisted by npm | `storybook-build` and the [Twig browser-module regression](#twig-browser-module-regression) in `scripts/test-twig-browser-modules.js` |

The runner reads [`config/consumer-contract.json`](../config/consumer-contract.json).
Update this table when the configuration changes a consumer model or its
verification checks.

The Drupal fixture's `a11y` command first performs its Vite and Storybook builds,
serves the built Storybook on a loopback HTTP origin, and runs Pa11y with axe
against the configured Twig story in a browser. This is an executable
accessibility check, not only a dependency-resolution assertion. Its Jest test
runs on jsdom 31 through `@emulsify/core/jest-environment-jsdom` and guards against
reintroducing `whatwg-encoding` into the installed dependency tree.

Long-running or side-effecting scripts such as `develop`, `vite`, `storybook`,
`coverage`, and `twatch` remain present in the representative Whisk manifest so
the metadata test can prove that every script named by the dependency contract
still exists. The fixture runner executes the finite scripts in each fixture's
`verify` field and the separate browser check if it has a `browserTest` field.

The `emulsify` binary is deliberately absent from the Whisk script table:
current representative Whisk scripts do not invoke it. Global or direct
installation of `@emulsify/cli` remains the supported path for running
`emulsify init` before a Core-backed project exists. The transitive local binary
is maintained as a Core 4.x compatibility bridge for installed projects.

### Twig Browser Module Regression

The `twig-browser-modules` fixture adds a hoisted `path@0.12.7` to reproduce
consumer trees where Twig's filesystem loader encounters a Node-oriented
polyfill. Puppeteer drives its managed Chrome by default. Set
`PUPPETEER_EXECUTABLE_PATH` to use a different Chrome executable.
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` remains accepted as a fallback for one
release. Run the finite regression with:

```sh
npm run fixtures:consumer -- --fixture twig-browser-modules
```

It renders a Twig story in the static Storybook build and dev server. With
Core's scoped resolver enabled, neither logs `Missing fs and path modules`.
The check then disables only that resolver through the documented project
Storybook override and requires the warning in both modes. After uninstalling
`path`, the same unmodified Twig runtime must render silently using Vite's
browser stub. Every server and browser is closed before the fixture exits.

### React Peer Matrix

The mixed Storybook fixture is built twice from the installed Core tarball:
once with React and React DOM 18.3.1, and once with React and React DOM 19.2.7.
Each build must contain the expected Twig, React, and autonomous custom-element
stories. This focused matrix checks both supported peer ranges without
duplicating the full repository test suite.

Run one matrix entry locally with:

```sh
npm run fixtures:consumer -- --fixture mixed-storybook --react 18
npm run fixtures:consumer -- --fixture mixed-storybook --react 19
```

## Whisk Evidence

Whisk's `package.json` declares only:

```json
{
  "dependencies": {
    "@emulsify/core": "^4.0.0"
  }
}
```

The same manifest invokes hoisted tooling from scripts:

| Whisk script                   | Hoisted command or Core config                                               | Contract packages                                                                                                                                                 |
| ------------------------------ | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `develop`                      | `concurrently --raw --no-shell npm:vite npm:storybook`                       | `concurrently`, plus the `vite` and `storybook` contract packages below.                                                                                          |
| `build`, `vite`                | `vite build --config node_modules/@emulsify/core/config/vite/vite.config.js` | `vite`, `sass`, `postcss`, `autoprefixer`, `babel-preset-minify`, and the build-time CSS packages compiled by Core.                                               |
| `storybook`, `storybook-build` | `storybook ... -c node_modules/@emulsify/core/.storybook`                    | `storybook`, `@storybook/react`, `@storybook/react-vite`, `@storybook/addon-a11y`, `@storybook/addon-links`, `@storybook/addon-themes`, `typescript`, `axe-core`. |
| `lint-js`                      | `eslint --config config/emulsify-core/eslint.config.js ...`                  | `eslint`, `@eslint/js`, `@babel/core`, and the ESLint config/plugin packages listed in the contract manifest.                                                     |
| `lint-styles`                  | `stylelint --config config/emulsify-core/stylelintrc.config.json ...`        | `stylelint`, `stylelint-config-standard-scss`, `stylelint-prettier`, `postcss-bem-linter` for the optional Core BEM plugin, `postcss-scss`.                       |
| `test`, `coverage`, `twatch`   | `jest ... --config ./config/jest.config.js`                                  | `jest`, `@jest/environment-jsdom-abstract`, `jsdom`, `@babel/core`, and `@babel/preset-env`. `coverage` also invokes `open-cli`.                                  |
| `a11y`                         | `node_modules/@emulsify/core/scripts/a11y.js -r` after `storybook-build`     | `pa11y`, `axe-core`, plus the Storybook build contract packages.                                                                                                  |

`normalize.css` is also part of the consumer contract. It is not imported by
Core source, but verified generated consumers import it from SCSS:
Compound uses `@use "~normalize.css/normalize"` and Emulsify UI Kit uses
`@use "../../../node_modules/normalize.css/normalize.css"`. Those styles are
compiled by the same Core Vite and Storybook scripts.

Core supplies TypeScript 6 for Storybook's server-side React docgen, including
in projects that author stories in JavaScript. TypeScript 7.0 lacks the compiler
API used by docgen. Projects that already pin TypeScript should check which
version Storybook resolves and verify that inferred Controls and Docs still work.
[Storybook TypeScript requirements](https://github.com/storybookjs/storybook/blob/v11.0.5/MIGRATION.md#typescript-59-or-newer).

## Installer Assumption

This contract assumes npm's default flat `node_modules` layout. npm installs
`@emulsify/core` and exposes dependency binaries/config packages in a way that
lets generated-theme scripts run without repeating every tool dependency in the
theme's own `package.json`.

Package managers that do not provide that layout are unsupported for generated
themes using the one-dependency Whisk pattern. In practice, pnpm's isolated
linker and Yarn Plug'n'Play require the consuming project to declare every tool
package it calls directly. That is outside Core's generated-theme contract. See
the [Known Limitations](../README.md#known-limitations) notes for the support
boundary.

## Changing The Contract

The fixture directories are deliberately small snapshots, not live checkouts of
the projects they model. When a generator changes its package scripts or
project structure:

1. Compare the generated output with the model named by the fixture's `model`
   field in `config/consumer-contract.json`.
2. Update the minimal package manifest or project files under
   `.github/fixtures/consumer/` and the reused source fixture only where the
   generated consumer actually changed. Do not add a direct dependency merely
   to make the fixture pass if the real consumer relies on Core to provide it.
3. Update the dependency-to-script mapping, finite `verify` list, expected
   output, and Storybook IDs in `config/consumer-contract.json` as needed.
4. Run the affected fixture, then run the complete suite:

   ```sh
   npm run fixtures:consumer -- --fixture whisk-drupal
   npm run fixtures:consumer
   ```

Before removing a dependency that appears unused in Core source, verify both
Core and known generated consumers. At minimum, check Whisk in
`emulsify-ds/emulsify-drupal`, Compound, and Emulsify UI Kit for scripts,
imports, and docs that rely on the package. If a package is kept for consumer
compatibility, add it to `config/consumer-contract.json` with a one-line note
and fixture coverage. If verification proves it unused, remove it from
`dependencies`, update the lockfile and contract metadata, and run the packed
consumer suite in the same change.
