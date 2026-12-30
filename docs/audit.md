# Project Audit

`emulsify-audit` scans an Emulsify project for migration and configuration
problems. Its default report is intended for people. The `--json` report is a
versioned interface for CI systems and downstream tools.

Run the audit from an installed project:

```sh
npx --no-install emulsify-audit
```

From an Emulsify Core checkout, select another project root explicitly:

```sh
node scripts/audit.js --root /path/to/project
```

Findings do not change the default exit status. Use a failure threshold when
the audit should enforce policy in CI.

The `internal-core-import` check accepts paths listed in the installed
Core package's export map, including `@emulsify/core/skins`. Importing a
private file such as `@emulsify/core/src/storybook/render-twig.js` still
raises a warning. Use the public `@emulsify/core/storybook` entry instead.

## Core 5 upgrade checks

After installing Core 5, preview the changes in the project root. Review the
proposed replacements before applying them. Regenerate the lockfile with
`npm install` if the manifest changes, rebuild, then run the audit again.

```sh
npx --no-install emulsify-audit --fix --dry-run
npx --no-install emulsify-audit --fix
npm install
npm run build
npx --no-install emulsify-audit --fail-on error
```

These checks run by default and use the [schema 1 report](#json-report-contract).
They share the [atomic writer and dry-run behavior](#fixing-css-asset-urls).
The audit never installs packages or edits a lockfile.

| Finding ID                     | Severity | What `--fix` does                                                                                                                           |
| ------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `stale-compiled-reference`     | Error    | Replaces a legacy application asset path when it maps to exactly one current output.                                                        |
| `storybook-version-mismatch`   | Error    | Pins `storybook` and packages from the same release to Core's exact version. Reports retired packages for manual migration.                 |
| `typescript-version-mismatch`  | Error    | Replaces a declaration outside or broader than Core's TypeScript range with that range. A compatible exact pin or narrower range can stay.  |
| `node-engine-mismatch`         | Warning  | Raises `engines.node` to Core's range if the project allows an older Node.js version. Update CI and version managers separately.            |
| `storybook-11-no-open`         | Warning  | Removes `--no-open` from a `storybook dev` command in a package script.                                                                     |
| `legacy-eslint-import-setting` | Warning  | Renames flat config `settings` keys from `import/` to `import-x/` and keeps the existing rule IDs.                                          |
| `legacy-stylelint-bem-plugin`  | Warning  | Replaces `stylelint-selector-bem-pattern` in `plugins` with `@emulsify/core/stylelint/selector-bem-pattern` and preserves the rule options. |

Version checks read the installed Core manifest and inspect the project's
dependencies, devDependencies, peerDependencies and optionalDependencies.
They leave undeclared packages alone.

For `@storybook/*` dependencies, the audit checks the `versions` map from
Core's installed Storybook. It pins release packages such as
`@storybook/addon-docs`. Independently versioned packages such as
`@storybook/storybook-deployer`, `@storybook/icons` and `@storybook/addon-designs`
produce no finding or edit. For a retired package, the error names the
[replacement](migration-5x.md#prepare-storybook-projects) and leaves the
declaration intact so you can update imports and configuration together.

The lint checks inspect static configs
in the project root, `config/` and `config/emulsify-core/`, including the
`stylelint` field in `package.json`. Review computed settings, shared values
and conflicting keys manually.

### Compiled file references

A build can succeed while a theme still requests missing CSS or JavaScript.
The audit checks local `dist/` and `components/` paths in the following places.

- Drupal `*.libraries.yml` CSS and JS entries and `*.info.yml` values under
  `libraries-override`, `libraries-extend` and `ckeditor5-stylesheets`.
- WordPress PHP source arguments to `wp_enqueue_style`, `wp_enqueue_script`,
  `wp_register_style` and `wp_register_script`. This includes string literals,
  `get_theme_file_uri('…')` and paths appended to a theme directory URI.
  Review dynamically constructed URLs yourself. The audit does not execute PHP.

Core derives destinations from Vite entries, copy rules, source roots and
Drupal's final mirror. It recognizes [4.6.1 paths](migration-5x.md#update-library-paths)
even before a build or when an old file is still present. When `dist/` exists,
it also checks for missing files. If a replacement is missing from the
existing build, `--fix` updates the path and reports the missing file.
Rebuild and run the audit again before deploying.
A matching filename alone is insufficient for an automatic fix.

For example, an SDC stylesheet can move from `dist/css/card/card.css` to
`components/card/card.css`. Only the path changes. Quotes, YAML layout,
comments, query strings and fragments stay intact. Review ambiguous matches,
duplicate YAML keys, shared anchors and source-only files manually. If the
proposed path is under `dist/storybook/`, decide whether to remove the
application reference or [make the source an application entry](migration-5x.md#separate-storybook-files).

## JSON Report Contract

Use `--json` to write exactly one JSON document to stdout:

```sh
npx --no-install emulsify-audit --json > audit-report.json
```

A schema-version 1 report has this shape:

```json
{
  "schemaVersion": 1,
  "tool": {
    "name": "@emulsify/core",
    "version": "5.0.0"
  },
  "root": ".",
  "summary": {
    "error": 0,
    "warn": 1,
    "info": 0
  },
  "files": {
    "stories": 1,
    "twig": 1,
    "code": 1,
    "styles": 0
  },
  "findings": [
    {
      "id": "legacy-twig-story",
      "severity": "warn",
      "path": "src/components/card/card.stories.js",
      "line": 5,
      "message": "Twig story appears to return an HTML string directly. This remains compatible, but renderTwig() is preferred for active migrations.",
      "details": [
        "imports Twig templates without renderTwig()",
        "appears to return Twig HTML strings directly"
      ],
      "docs": "https://github.com/emulsify-ds/emulsify-core/blob/v5.0.0/docs/storybook.md#legacy-twig-story-compatibility"
    }
  ]
}
```

The top-level fields are:

- `schemaVersion`: Integer version of the JSON contract. This is independent of
  the package version and changes only for incompatible contract changes.
- `tool`: Package identity. `tool.version` is the installed Emulsify Core
  version and changes independently of `schemaVersion`.
- `root`: Always `"."`, representing the selected scan root.
- `summary`: Finding counts. The `error`, `warn`, and `info` keys are always
  present, including when their value is zero.
- `files`: Counts for the normalized story, Twig, code, and style scan sets.
  These categories can overlap; for example, a JavaScript story is counted in
  both `stories` and `code`. Do not add them together as a unique-file total.
- `findings`: Findings in deterministic scan order.

Each finding contains:

- `id`: Stable identifier intended for filters and automation.
- `severity`: One of `error`, `warn`, or `info`.
- `message`: Human-readable explanation.
- `path`: Optional project-relative path using `/`, with no leading `./`.
- `line`: Optional positive, one-based line number.
- `details`: Optional array of human-readable detail strings.
- `docs`: Optional documentation URL. Links to Core guides use the GitHub
  tag for the installed `tool.version`. If you are testing an unreleased
  build, the tag may not exist yet. Check the guides in
  `node_modules/@emulsify/core/docs/` or the matching checkout.

Optional finding fields are omitted when unavailable. They are not emitted as
`null` or as internal `undefined` values. The formatter removes the selected
project root from finding messages and details. Other configured values in that
human-readable text are not structured paths and should not be parsed as such.

### Compatibility Expectations

The following are part of the machine-readable contract:

- required field names and value types;
- severity names and meanings;
- finding object field names and value types;
- existing finding IDs.

Renaming or removing those fields or IDs, or changing their meaning
incompatibly, requires a `schemaVersion` increase. Adding a new finding ID or a
new optional field is compatible and does not require a schema-version change.
Consumers should tolerate both.

Finding messages, details, documentation URLs, counts, and ordering can change
as checks improve or project contents change. Output ordering is deterministic
for reproducible reports, but consumers should select JSON fields by name
rather than relying on object-key order.

The focused `emulsify-audit-twig-stories --json` command uses the same envelope
and normalized finding shape. Its `files` counts describe only that focused
story scan, and its existing `--fail-on-found` option remains the way to make
migration candidates fail the command.

## Project Configuration Findings

An unreadable or malformed `project.emulsify.json` produces a
`project-config-resolution-failed` error. The finding points to the file and
reports the read or parse failure. When Node reports a line number, the JSON
finding includes it in `line`. The audit continues with the fallback
configuration, and `--fail-on error` makes this finding fail the command.

## Generated theme scripts

`generated-package-json-migration-needed` lists missing scripts or old
Webpack commands in a generated theme or a project using Core's build
scripts. Update your own `package.json` manually. Updating a starter leaves
existing projects unchanged.

Compare `build`, `vite` and `develop` with the quick start in Core's README.
Keep project-specific steps, switch the build and watcher to Vite and
remove obsolete `webpack` and `build-dev` scripts. If either audit script
is missing, add it under `scripts`.

```json
{
  "audit": "emulsify-audit",
  "audit:twig-stories": "emulsify-audit-twig-stories"
}
```

Run `npm run build` and `npm run audit` to verify the updated commands.

## Failure Thresholds

For the combined `emulsify-audit` command, `--fail-on` controls whether a
completed scan exits with status 1:

| Option            | Exit 1 when the completed scan contains      |
| ----------------- | -------------------------------------------- |
| No threshold      | Never because of findings                    |
| `--fail-on error` | At least one error                           |
| `--fail-on warn`  | At least one error or warning                |
| `--fail-on info`  | At least one error, warning, or info finding |
| `--fail-on any`   | Any finding                                  |
| `--fail-on-found` | Compatibility alias for `--fail-on any`      |

The process exit codes are:

- `0`: The scan completed and did not meet its failure threshold.
- `1`: The scan completed and met its failure threshold.
- `2`: Arguments were invalid, or audit setup/execution failed.

## Ignored Storybook Overrides

`ignored-storybook-override-export` is a warning that names an ignored project
Storybook override export and points to its source line. Review the settings
before applying a fix because the rewritten exports take effect in Storybook.
The finding counts toward `--fail-on warn`.

The audit can rename a direct `export const overrideParams` declaration to
`export const parameters` in `preview.js`, or turn a direct
`export const configOverrides = …` declaration into `export default …` in
`main.js`. It offers the edit only when the legacy identifier appears once and
the rewrite is unambiguous. Inspect the proposed edits with
`npx emulsify-audit --fix --dry-run`, then use `npx emulsify-audit --fix` to apply
them. See [Storybook override shapes](extension-points.md#storybook-preview-overrides).

## Storybook 11 Readiness

Core 5 checks Storybook 11 settings on every audit. Run the audit from your
project root to find removed settings such as `parameters.options.storySort`.

```sh
npx --no-install emulsify-audit
npx --no-install emulsify-audit --json
```

On Core 4.6, add `--storybook-11` to check readiness before upgrading. Core 5
still accepts that flag so existing scripts get the same findings and fixes
with or without it.

The checks inspect stories, project Storybook overrides and the root
`package.json`. The Testing Library check also inspects imports under the
configured source roots. Each readiness finding is a warning with a file and
line. Projects using [`--fail-on warn`](#failure-thresholds) may now fail CI
on these warnings. The [Core 5 upgrade checks](#core-5-upgrade-checks) can
also report separate version errors.

| Finding ID                                | What to review                                                                                                                                                                   |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storybook-11-csf-story-annotation`       | Convert `Story.story = { ... }` annotations to CSF 3. Run `npx storybook@11 migrate csf-2-to-3 --glob "<story glob>"` for your stories.                                          |
| `storybook-11-argtypes-default-value`     | Set starting argument values in `args` and remove `argTypes.<name>.defaultValue`.                                                                                                |
| `storybook-11-globaltypes-default-value`  | Set starting toolbar values in the preview override's `initialGlobals`.                                                                                                          |
| `storybook-11-default-viewport`           | Set the starting viewport in `initialGlobals.viewport.value`.                                                                                                                    |
| `storybook-11-story-sort`                 | Move `parameters.options.storySort` from the preview override to `storySorts` in the main override when you upgrade.                                                             |
| `storybook-11-component-subtitle`         | Move `parameters.componentSubtitle` to `parameters.docs.subtitle`.                                                                                                               |
| `storybook-11-feature-flag`               | Review the removal of `argTypeTargetsV7`, `disallowImplicitActionsInRenderV8`, `legacyDecoratorFileOrder` or `changeDetection` before dropping the flag from your main override. |
| `storybook-11-legacy-context`             | Replace context reads of `kind` and `story` with `title` and `name`. Use the story or component's declared arg types where you read `context.argTypes`.                          |
| `storybook-11-legacy-links`               | Update `LinkTo` and `linkTo` to use the supported title and name inputs.                                                                                                         |
| `storybook-11-theme-parameters`           | Replace `useThemeParameters` with a read of `context.parameters.themes`.                                                                                                         |
| `storybook-11-vision-simulation`          | Review use of `protanomaly`, `deuteranomaly` or `tritanomaly`. Choose a supported vision simulation if your workflow still needs one.                                            |
| `storybook-11-global-import`              | Use native `globalThis` in place of `@storybook/global`, which is deprecated in Storybook 11.                                                                                    |
| `storybook-11-testing-library-dependency` | Declare each imported `@testing-library/*` package in your own `package.json`.                                                                                                   |
| `storybook-11-flow`                       | Move story source to supported JavaScript or TypeScript syntax and remove any `@flow` pragma.                                                                                    |
| `storybook-11-test-runner`                | Migrate off `@storybook/test-runner` before upgrading. Vite projects can use the Storybook Vitest addon.                                                                         |
| `storybook-11-no-open`                    | Remove `--no-open` from `storybook dev` scripts after upgrading. Storybook 11 leaves the browser closed by default.                                                              |

The audit offers Storybook 10-compatible story fixes for single, unambiguous
occurrences of `argTypes.<name>.defaultValue` and
`parameters.componentSubtitle`. Review the proposed removal of the deprecated
default or move to `parameters.docs.subtitle` before applying it.

```sh
npx --no-install emulsify-audit --fix --dry-run
npx --no-install emulsify-audit --fix
```

See the [Storybook 11 migration guide](https://github.com/storybookjs/storybook/blob/v11.1.0/MIGRATION.md#from-version-10x-to-1100).

## Fixing CSS Asset URLs

With asset rebasing enabled (the default), `/assets/...` and `@assets/...` are
equivalent first-class Sass/CSS asset aliases. The audit validates both against
the same project asset roots and leaves both unchanged without a repair
finding. If `assets.rebase` is disabled, the audit warns that Core will not
resolve `@assets/...`.

`--fix` rewrites legacy CSS and Sass asset URLs to `/assets/...`, the stable
canonical autofix output, when exactly one file under one asset root answers to
them. That covers the two non-portable shapes: the bare `url('assets/...')`
form, and a relative URL whose depth suits the emitted CSS rather than the
stylesheet. See
[Asset References](https://github.com/emulsify-ds/emulsify-core/blob/b0910e2997e581e4ac95e4bfb924eae822fc7964/docs/asset-references.md#why-a-relative-path-is-not-portable) for
why those break.

```bash
npx emulsify-audit --fix --dry-run   # report the rewrites, touch nothing
npx emulsify-audit --fix             # apply them
```

`--dry-run` requires `--fix`; on its own it is an argument error. Quote style
and any `?query` or `#hash` suffix are preserved. A URL whose Sass interpolation
has not been expanded is never rewritten — the edit belongs on the variable
declaration, and same-file variable scanning cannot see what else depends on it.
An ambiguous URL is reported with its candidates and left alone.

`--fail-on` is evaluated against the findings that remain after fixing, so a
real `--fix` run can turn a failing audit green. That is safe because the fix is
idempotent: re-running the audit on the rewritten source reports nothing. A
`--dry-run` subtracts nothing. If one source file cannot be read, validated, or
replaced, its fixes are listed as skipped with the reason, its findings remain
in the report, and other files are still attempted.

Real fixes use an exclusive same-directory temporary file and atomic rename.
The replacement preserves the target's mode and ownership, cleans active temp
files on normal errors, process exit, `SIGINT`, and `SIGTERM`, and sweeps temp
orphans belonging to dead processes at the start of the next real `--fix` run.
A dry run never performs that cleanup.

Atomic rename replaces the inode at the target path. Consequently, hardlinks
to the old inode keep the old bytes while the rewritten path becomes a new
single-link inode. On POSIX systems, a read-only file can still be replaced
when its parent directory permits replacement; the new inode retains the
read-only mode. File mode alone is therefore not a way to protect a source from
`--fix`—make the parent directory non-writable or use `--dry-run` instead.

In JSON mode, `--fix` adds an optional top-level `fixes` block:

```json
{
  "fixes": {
    "dryRun": false,
    "applied": [
      {
        "path": "src/components/card/card.scss",
        "line": 4,
        "from": "../../assets/images/hero.jpg",
        "to": "/assets/images/hero.jpg"
      }
    ],
    "skipped": []
  }
}
```

An exit status of 1 still produces a normal report. In JSON mode, an exit
status of 2 produces a distinct error document instead of a findings report:

```json
{
  "schemaVersion": 1,
  "tool": {
    "name": "@emulsify/core",
    "version": "5.0.0"
  },
  "error": {
    "code": "invalid-arguments",
    "message": "--fail-on must be one of: error, warn, info, any."
  }
}
```

The error code is `invalid-arguments` for command-line errors and
`audit-failed` for setup or execution failures. JSON errors are written as one
document to stdout without usage text. Human-readable errors retain concise
messages and usage guidance on stderr. `--help` is human-readable and should
not be combined with `--json`.

## CI Examples

Preserve the audit status while inspecting its report:

```sh
status=0
npx --no-install emulsify-audit --json --fail-on warn > audit-report.json || status=$?
jq '{summary, files}' audit-report.json
exit "$status"
```

Use `jq` to own a custom findings policy while leaving the audit itself
non-failing:

```sh
npx --no-install emulsify-audit --json |
  jq -e '.summary.error == 0 and .summary.warn == 0'
```

Filter by stable finding ID:

```sh
jq '.findings[] | select(.id == "legacy-twig-story")' audit-report.json
```
