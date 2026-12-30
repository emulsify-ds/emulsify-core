# Contributing to Emulsify Core

## Set up the repository

Start with the [local check commands](../AGENTS.md#local-checks). They use the
pinned development runtime and npm's locked install. After `nvm use`, install
the repository's pinned npm version with `npm install --global npm@12.2.3`
before running `npm ci`. A clean or uncached install needs access to the package
registry. Browser checks also need a Chrome executable. See the
[browser requirements and local checks](agents/workflow-facts.md#browser-checks)
if an install or a browser launch fails.

For documentation changes, verify changed commands and examples. Report any
check you cannot run and why.

## Benchmarks, examples, and fixtures

Use only Emulsify projects or invented projects for benchmarks, examples,
and fixtures. When reproducing a problem from a client project, create a
minimal fixture with invented names, URLs, and assets. Leave out private
repository links and screenshots from the original project.

## Choosing checks

Start with [How Core fits together](architecture.md) to trace plugin order,
project overrides and the tests for each subsystem.

Choose the row for the behavior you changed. Column two points to the guide to
update when the public behavior changes. The paths in column three are examples
for the focused command in the [local checks](../AGENTS.md#local-checks).
Select each named fixture with `--fixture` on the appropriate runner. Both
runners support `--list` to confirm valid names.

| Change area                                    | Guide                                                                                  | Focused tests                                                                                                                                | Fixture selection                                                                                                                                                                    |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Vite config, platform, or output layout        | [Project structure](project-structure.md), [extension points](extension-points.md)     | `config/vite/project-config.test.js`, `config/vite/project-extensions-build.test.js`, `config/vite/plugins/assets/mirror-components.test.js` | Release `drupal-sdc-src-components`, `no-platform-src-components`, `wordpress-src-components`, `legacy-components`, or `structure-implementations`, according to the layout changed. |
| Asset URL handling and copies                  | [Asset references](asset-references.md)                                                | `config/vite/plugins/assets/css-asset-rebase.test.js`, `config/vite/plugins/assets/copy-files.test.js`                                       | Release `asset-rebase-disabled` for alias behavior, or the matching non-self-contained fixture for path and copy behavior.                                                           |
| Twig compilation or the browser loader         | [Storybook](storybook.md), [native Twig extensions](native-twig-extensions.md)         | `config/vite/plugins/twig/twig-module.test.js`, `.storybook/twig-browser-modules.test.js`                                                    | Release `mixed-storybook` for rendering or `large-twig-storybook` for build size. Consumer `twig-browser-modules` for the browser loader.                                            |
| Storybook overrides, React, or custom elements | [Extension points](extension-points.md), [component authoring](component-authoring.md) | `.storybook/preview.test.js`, `src/storybook/preview-annotations.test.js`                                                                    | Release `mixed-storybook`. Consumer `mixed-storybook` for both React versions.                                                                                                       |
| Audit or component inspector                   | [Project audit](audit.md), [component inspector](component-inspector.md)               | `scripts/audit/index.test.js`, `scripts/audit/report.test.js`, `scripts/inspect-components.test.js`                                          | Consumer `whisk-drupal` for the installed audit wrappers.                                                                                                                            |
| Accessibility                                  | [Accessibility](accessibility.md)                                                      | `scripts/a11y.test.js`, `scripts/a11y-outcomes.test.js`                                                                                      | Consumer `whisk-drupal` for Pa11y. Release `mixed-storybook` for browser coverage.                                                                                                   |
| Build reporter                                 | [Develop reporter](develop-reporter.md)                                                | `config/vite/plugins/__tests__/reporter-facts.test.js`, `config/vite/plugins/__tests__/reporter-plugin.test.js`                              | Release `no-platform-src-components`, or `drupal-sdc-src-components` for mirrored output.                                                                                            |
| Package contents and dependency contract       | [Dependency contract](dependency-contract.md)                                          | `scripts/package-files.test.js`, `scripts/install-script-policy.test.js`                                                                     | Choose the affected packed consumer from the contract table and run the package checks below.                                                                                        |
| Release verification                           | [Release verification](release.md)                                                     | `scripts/verify-release-analysis.test.js`, `scripts/release-evidence.test.js`                                                                | Use the release guide's aggregate check for a release candidate.                                                                                                                     |

For a specific fixture, use the corresponding runner. These examples cover a
release-source fixture and one installed consumer.

```sh
npm run fixtures:release -- --fixture mixed-storybook
npm run fixtures:consumer -- --fixture none
```

## Branches, commits, and review

Open ordinary contribution branches against `develop`. Use a descriptive
branch name such as `fix/preview-default-parameters` or
`docs/agent-instructions`. Use an integration branch as the target when
maintainers are staging a release there.

Use [Conventional Commits](https://www.conventionalcommits.org/) and run local
checks before opening the pull request. Fill in the
[pull request template](../.github/PULL_REQUEST_TEMPLATE.md) with the scope,
check results, and compatibility impact. Keep pull requests into `develop`
or `main` current with their base and get one approving review. See the
[required checks](release.md#checks-required-by-branch-protection) for the
current protection rules.

For release changes, use the [review record](release-review.md#review-record)
and the [release calculation](release.md#release-calculation).

## Check package contents

For changes to shipped files, public exports, or runtime dependencies, run
both checks. Compare the dry-run manifest with the intended package surface,
then use the smoke test to check the installed tarball in a clean consumer.

```sh
npm run pack:dry-run
npm run smoke:pack
```

When updating a dependency with an approved install script, verify that the
lockfile and version-pinned approvals agree. See the
[installer evidence](dependency-review-4.5.2.md#package-resolution-and-installer-approvals).

## Generated files

Make edits in the source or configuration that produces the output. To refresh
builds, coverage, release evidence, benchmarks, or historical security
evidence, follow the [producer links](agents/workflow-facts.md#generated-and-oversized-files)
and include only the generated changes that belong in the pull request.
