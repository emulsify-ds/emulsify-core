# Emulsify Core Documentation

## Use Core

Start with the [quick start](../README.md#quick-start) to build a Twig component
and see it in Storybook. The guides below cover day-to-day project work.

| Topic                                                | Use This When                                                                                                         |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| [Component Authoring](component-authoring.md)        | Choosing Twig, React, custom element, or mixed Storybook authoring and comparing component examples.                  |
| [Storybook](storybook.md)                            | Rendering Twig and custom element stories, using public helpers, and mixing authoring models.                         |
| [Skins](skins.md)                                    | Selecting a design for a build, authoring skin slots, and switching skins in Storybook.                               |
| [Accessibility](accessibility.md)                    | Running Pa11y checks, choosing a WCAG preset, and interpreting reports and exit codes.                                |
| [Project Structure And Output](project-structure.md) | Configuring `src/components`, root `./components`, `variant.structureImplementations`, asset roots, and output paths. |
| [Asset References](asset-references.md)              | Referencing fonts, SVGs, images, and other files from project root or configured asset roots in Sass, CSS, and Twig.  |
| [Platform Adapters](platform-adapters.md)            | Understanding `none`, `wordpress`, `drupal`, platform resolution order, and Drupal SDC behavior.                      |
| [Extension Points](extension-points.md)              | Customizing Vite, Sass, PostCSS, Storybook, Twig, ESLint, Stylelint, Prettier, Jest and Pa11y.                        |
| [Develop Reporter](develop-reporter.md)              | Reading `npm run develop` and `npm run build` output, project facts, compiled-file summaries, and verbosity controls. |
| [Native Twig Extensions](native-twig-extensions.md)  | Using `bem()`, `add_attributes()`, Storybook `include()`/`source()`, and `switch/case/default/endswitch` in Twig.js.  |
| [Twig/PHP Parity](twig-php-parity.md)                | Checking which native Twig helpers match the pinned Drupal/Tools behavior and which cases need review.                |
| [Component Inspector](component-inspector.md)        | Listing recognized Twig component templates, exact references, shorthand collisions, and expected output paths.       |
| [Performance](performance.md)                        | Understanding sourcemaps, eager Twig imports, Tailwind scanning, copied files, and fixture validation.                |
| [Working With Coding Agents](coding-agents.md)       | Using installed Emulsify tools safely and adding guidance to a theme or design system.                                |

## Upgrade

Check the [compatibility and support policy](version-evolution.md#compatibility-and-support-policy)
for current requirements and the rules for 5.x and 4.x.

| Topic                                         | Use This When                                                                          |
| --------------------------------------------- | -------------------------------------------------------------------------------------- |
| [5.x Migration](migration-5x.md)              | Upgrading existing projects to the Core 5 runtime and tooling.                         |
| [Project Audit](audit.md)                     | Running human or versioned JSON project audits and configuring CI failure thresholds.  |
| [Dependency Contract](dependency-contract.md) | Understanding why generated themes rely on Core runtime dependencies and npm hoisting. |
| [Migration To 4.x](migration-4x.md)           | Upgrading a pre-4.x/Webpack project while preserving existing structures.              |
| [Version Evolution](version-evolution.md)     | Understanding how Emulsify Core has evolved across major releases.                     |

## Contribute

The [maintainer decision register](maintainer-decisions.md) tracks open questions
and supporting evidence. Its options are still under review.

| Topic                                            | Use This When                                                                                                  |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| [Contributing](contributing.md)                  | Setting up a local checkout, choosing checks, and opening a pull request.                                      |
| [How Core fits together](architecture.md)        | Tracing the Vite plugin order, project overrides, Storybook, audit and security checks to their tests.         |
| [Security policy](../SECURITY.md)                | Checking supported versions and reporting a vulnerability privately.                                           |
| [Release Verification](release.md)               | Running release checks, tarball smoke tests, and semantic-release dry runs before publishing.                  |
| [Release Pull Request Review](release-review.md) | Reviewing large release pull requests by independent API, runtime, consumer, accessibility, and release risks. |

## Release records

| Release notes              | Reviews and evidence                                                                                                                                                       |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [5.0.0](releases/5.0.0.md) | [Verification](releases/5.0.0-verification.md) · [Security](security-5.0.0.md)                                                                                             |
| [4.6.1](releases/4.6.1.md) |                                                                                                                                                                            |
| [4.6.0](releases/4.6.0.md) |                                                                                                                                                                            |
| [4.5.2](releases/4.5.2.md) | [Dependency review](dependency-review-4.5.2.md)                                                                                                                            |
| [4.5.0](releases/4.5.0.md) | [Assessment](releases/4.5.0-assessment.md) · [Performance](releases/4.5.0-performance.md) · [Verification](releases/4.5.0-verification.md) · [Security](security-4.5.0.md) |
| [4.4.0](releases/4.4.0.md) |                                                                                                                                                                            |
| [4.3.1](releases/4.3.1.md) |                                                                                                                                                                            |
| [4.3.0](releases/4.3.0.md) |                                                                                                                                                                            |
