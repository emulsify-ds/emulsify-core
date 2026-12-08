# Working With Coding Agents

Use this guide from a theme or design system that has installed
`@emulsify/core`. Run the commands from the consuming project's root.

## Work In The Consuming Project

The build and Storybook load the shared tooling from
`node_modules/@emulsify/core`. Set the platform, source roots, and asset roots
in `project.emulsify.json`. Put project-specific Vite, Storybook, and
accessibility customization in `config/emulsify-core/` using the documented
[extension points](extension-points.md). Leave the installed Core files intact.

Edit the project's source files and rebuild. Treat `dist/` as generated output.
When Drupal SDC mirroring is enabled, the mirrored files in root `components/`
are generated too. Some projects use root `components/` as their source tree.
Check the [output path matrix](project-structure.md#output-path-matrix) before
changing files there.

## Inspect The Project With JSON

Call the installed executables directly for machine-readable output. The
[component inspector](component-inspector.md#json-output) lists recognized Twig
templates, their references, and expected output paths. The
[audit](audit.md#json-report-contract) reports configuration and migration
findings.

```sh
npx --no-install emulsify-inspect-components --json
npx --no-install emulsify-audit --json
npx --no-install emulsify-audit --json --fail-on warn --fix --dry-run
```

`--fix --dry-run` previews eligible edits without changing source files.
`--fail-on warn` makes warnings and errors fail the check. Exit status `1`
still comes with a complete findings report. See
[failure thresholds](audit.md#failure-thresholds) for the other exit statuses.

## Capture Build Output

For a project with a `build` script, disable the reporter's color and Unicode
decoration when collecting logs. Add `EMULSIFY_VERBOSE=2` for per-file input and
output listings. See the [reporter options](develop-reporter.md#environment-variables).

```sh
NO_COLOR=1 EMULSIFY_NO_UNICODE=1 npm run build
NO_COLOR=1 EMULSIFY_NO_UNICODE=1 EMULSIFY_VERBOSE=2 npm run build
```

## Instructions For Your Project

Copy this block into `AGENTS.md` in the consuming project.

```markdown
When working on Emulsify tasks, read the
[coding-agent guide](https://github.com/emulsify-ds/emulsify-core/blob/main/docs/coding-agents.md)
for project inspection and build logs. Consult the
[extension points](https://github.com/emulsify-ds/emulsify-core/blob/main/docs/extension-points.md)
before changing the build or Storybook configuration.
```
