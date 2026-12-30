# How Core fits together

Start at [`package.json`](../package.json). The `exports` and `bin` fields
name public imports and commands. The `files` list determines what reaches
an installed project. [Package tests](../scripts/package-files.test.js)
check the dry-run tarball inventory.

## Where to trace a change

| Area                                        | Responsibility                                                                                                                                                                                             | Focused tests                                                                                                                                                                                  |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`config/vite/`](../config/vite/)           | `project-config.js` reads `project.emulsify.json` and the environment. The platform adapter and `project-structure.js` determine roots and output paths. `entries.js` selects inputs for `vite.config.js`. | [Structure](../config/vite/project-structure.test.js), [entries](../config/vite/entries.test.js), [plugins](../config/vite/plugins.test.js)                                                    |
| [`.storybook/`](../.storybook/)             | `main.js` discovers stories and static directories. `main-vite.js` adapts the shared Vite config. `preview.js` prepares the story iframe and `manager.js` themes the surrounding UI.                       | [Main](../.storybook/main.test.js), [preview](../.storybook/preview.test.js), [manager browser check](../scripts/test-storybook-manager.js)                                                    |
| [`src/`](../src/)                           | `extensions/` registers native Twig helpers. `storybook/` provides story renderers, Twig resolution and preview behavior shared by Core and projects.                                                      | [Twig registration](../src/extensions/twig/__tests__/register.test.js), [Twig stories](../src/storybook/render-twig.test.js), [custom elements](../src/storybook/render-web-component.test.js) |
| [`scripts/audit/`](../scripts/audit/)       | `emulsify-audit` uses the build's project config. `index.js` runs checks, `report.js` formats findings and `fix.js` applies eligible edits.                                                                | [Checks](../scripts/audit/index.test.js), [reports](../scripts/audit/report.test.js), [fixes](../scripts/audit/fix.test.js)                                                                    |
| [`scripts/security/`](../scripts/security/) | `consumer-audit.js` installs packed Core, runs npm audit with and without dev dependencies, checks the advisory policy and writes evidence under `docs/security/<version>/`.                               | [Audit policy](../scripts/security/audit-policy.test.js)                                                                                                                                       |

## Vite plugin order

[`makePlugins`](../config/vite/plugins/index.js) registers plugins in this
order. Vite also uses each plugin's `apply` and `enforce` settings when
running hooks.

1. Provide virtual Twig extension installers, template globs and asset
   sources. Transform imported Twig modules, then add Vituum's Twig plugins.
2. Generate the SVG sprite, expand Sass glob imports, load YAML and support
   legacy `require.context` calls.
3. Capture development CSS maps, rebase asset URLs, make URLs relative to
   the final stylesheet, then emit the maps. Compare the final bytes before
   skipping unchanged watch output.
4. Copy Twig and component metadata, then static assets. When Drupal SDC
   mirroring is enabled, adjust chunk URLs before the mirror moves component
   files into `./components/`.
5. Append the reporter when diagnostics are available. It includes copied
   files and accounts for unchanged output skipped during watch builds.

## How projects extend Core

Paths below are relative to the project's `config/emulsify-core/`.

- [Vite's loader](../config/vite/project-extensions.js) selects the first
  `vite/plugins.*` file in `.mjs`, `.js`, `.cjs`, `.mts`, `.ts` order and awaits
  its default export or factory. [The shared config](../config/vite/vite.config.js)
  appends project plugins after Core's and merges the `extendConfig` patch.
- [Storybook](../src/storybook/main-config.js) accepts a default object or
  factory in `storybook/main.js`. Core's `viteFinal`, `previewHead` and
  `managerHead` pass their results to the corresponding project hooks. The
  named `extendConfig` runs last and can replace a hook. The preview and
  manager load `storybook/preview.js` and `storybook/theme.js` respectively.
- [Twig](../config/vite/plugins/twig/extensions.js) calls the default export
  of `twig/extensions.js` on each instance after native and enabled Drupal
  helpers, including isolated templates in the browser.

See the [extension examples](extension-points.md). The `tool-customization`
[packed consumer](../.github/fixtures/consumer/tool-customization) exercises
the theme build and both development and static Storybook. Run it with
`npm run fixtures:consumer -- --fixture tool-customization`.
