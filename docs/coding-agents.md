# Working with coding agents

Run these commands from the theme or design system that installs Core.
Use `npm ls @emulsify/core` to check the installed version and `npm run` to
list project scripts. Read `project.emulsify.json` for the platform, source
roots and asset roots. Make changes in the project. Reinstalling dependencies
replaces changes under `node_modules/`.

The examples use npm, a POSIX shell, a `src/components/` source root and
project scripts named `build` and `storybook-build`. Adapt those names and
paths to the project. Check the [output matrix](project-structure.md#output-path-matrix)
before editing `components/`. It can be an authored source root or generated
Drupal single-directory component (SDC) output. Treat `dist/` as generated.

## Upgrade from 4.x

On Core 4.6.1, run `npx --no-install emulsify-audit --storybook-11 --json`
before changing packages. Save the readiness findings, deployed file paths
and current story IDs for comparison. Follow the [5.x migration guide](migration-5x.md)
to select Node.js 26.13.0 or later locally and in CI, and align direct
Storybook and TypeScript dependencies.

For a published release, run `npm install @emulsify/core@^5`. For a candidate
in a scratch copy, use `npm install ../emulsify-core-5.0.0.tgz` with the
tarball in the parent directory. Confirm `npm ls @emulsify/core` reports 5.x.

```sh
npx --no-install emulsify-audit --fix --dry-run
```

Expect proposed fixes and any manual steps. The preview leaves project
files unchanged. After reviewing the changes, apply the eligible fixes
and refresh the lockfile if the manifest changed.

```sh
npx --no-install emulsify-audit --fix
npm install
npm run build
npx --no-install emulsify-audit --fail-on error
```

Expect a successful build and no remaining audit errors. Review warnings
and compare each library path with the emitted files. A successful build
alone cannot confirm that a theme loads the new CSS and JS. Rebuild
Storybook and compare the story IDs with the saved index.

## Add a component with a story

For a new Twig button, run `mkdir -p src/components/button` and add
`button.twig` and `button.stories.js` from the
[Twig button example](component-authoring.md#twig-button-example).
Use a different name if the component already exists. Include the project's
usual component metadata, such as `button.component.yml` for Drupal SDC.

```sh
npx --no-install emulsify-inspect-components --json --filter button
npm run build
npm run storybook-build
```

Look for the button in `components[]`. The
[inspector](https://github.com/emulsify-ds/emulsify-core/blob/b0910e2997e581e4ac95e4bfb924eae822fc7964/docs/component-inspector.md#json-output)
lists `source`, template
references in `namespaces` and the expected output directory in `location`.
It can predict that directory before the first build. Check the actual
files after building. The [Storybook](storybook.md#twig-stories) index
(`.out/index.json` when the output is `.out/`) should include
`components-button--default`. Open **Components → Button → Default** and
look for **Read more**.

## Change a bundled tool's settings

Find the project file in the [extension table](extension-points.md).
Check whether the project script passes a different file with `--config`.
For example, use the [ESLint example](extension-points.md#eslint-stylelint-and-prettier)
in the project's `eslint.config.js` to add `no-alert` after Core's rules.

```sh
npx --no-install eslint --print-config src/components/button/button.stories.js
```

The effective config should contain `"no-alert": [2]` under `rules`. If the
project selects a config explicitly, pass that same `--config` here. Rerun
the project's lint script to check the effect on its source files.

## Add a skin

Create `src/skins/dusk/skin.json` with `{ "name": "dusk", "label": "Dusk" }`.
For the button above, add these files under `src/components/button/`.
Merge the imports with existing structure styles if the button has them.

| File                           | Contents                                                  |
| ------------------------------ | --------------------------------------------------------- |
| `button.scss`                  | `@use 'button-skin';`                                     |
| `_button-skin.scss`            | `@forward 'emulsify-skin:components/button/button-skin';` |
| `skins/dusk/_button-skin.scss` | `.button { color: var(--role-button-text, navy); }`       |

```sh
EMULSIFY_SKIN=dusk npm run build
```

Inspect the button CSS for `--role-button-text`. With
`EMULSIFY_SKIN=none npm run build` the slot contributes no styles. If the
slot was the only source of CSS, the stylesheet can be empty or absent.
Run `npm run build` again to restore the project's configured selection.
When Dusk is the only installed skin and no default is set, Core picks it
automatically.
See [skin selection](skins.md#choose-the-active-skin) and
[module locations](skins.md#where-skin-modules-live) before adding a second
skin or moving a module into its package.

## Read build and audit output

```sh
NO_COLOR=1 EMULSIFY_NO_UNICODE=1 npm run build
NO_COLOR=1 EMULSIFY_NO_UNICODE=1 EMULSIFY_VERBOSE=2 npm run build
```

The first command gives plain [Core logs](https://github.com/emulsify-ds/emulsify-core/blob/b0910e2997e581e4ac95e4bfb924eae822fc7964/docs/develop-reporter.md#environment-variables).
Check the platform and input roots,
then the output destinations, file counts and largest files. The second
adds per-file listings. For a missing asset, trace the source to its
expected destination and check the library reference against that path.

Call the installed CLIs directly to keep script banners out of JSON.

```sh
npx --no-install emulsify-inspect-components --json
npx --no-install emulsify-audit --json
npx --no-install emulsify-audit --json --fail-on warn --fix --dry-run
```

The inspector lists recognized non-partial Twig templates. For the
[audit report](audit.md#json-report-contract), check `schemaVersion`,
`tool.version` and `summary`. Use the finding ID, severity, path and line
when available to locate each issue. By default a completed scan exits
`0` even with findings. The last command exits `1` for warnings or errors
and still returns the report. Exit `2` means an argument or execution
error. See [failure thresholds](audit.md#failure-thresholds).

## Instructions for your project

Copy this block into the project's root `AGENTS.md` so each install supplies
the instructions for its own version.

```markdown
For Emulsify work, read `node_modules/@emulsify/core/docs/coding-agents.md`.
Use the guides in `node_modules/@emulsify/core/docs/` for the installed
version. Check `project-structure.md` before editing components and
`extension-points.md` before changing tooling. Edit project sources and
configuration. Leave installed Core files and generated output alone.
Preview audit changes with `npx --no-install emulsify-audit --fix --dry-run`.
```
