# Emulsify Core Documentation

These docs expand on the short project README and are organized by the task a project maintainer is usually trying to complete.

For current consumer requirements and the 5.x and 4.x compatibility rules,
start with the [compatibility and support policy](version-evolution.md#compatibility-and-support-policy).
The [maintainer decision register](maintainer-decisions.md) holds unresolved
questions, evidence, and next actions; its options are not support commitments.

| Topic                                                    | Use This When                                                                                                                  |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| [Contributing](contributing.md)                          | Setting up a local checkout, choosing checks, and opening a pull request.                                                      |
| [How Core fits together](architecture.md)                | Tracing the Vite plugin order, project overrides, Storybook, audit and security checks to their tests.                         |
| [Version Evolution](version-evolution.md)                | Understanding how Emulsify Core has evolved across major releases.                                                             |
| [5.x Migration](migration-5x.md)                         | Upgrading existing projects to the Core 5 runtime and tooling.                                                                 |
| [Component Authoring](component-authoring.md)            | Choosing Twig, React, custom element, or mixed Storybook authoring and comparing component examples.                           |
| [Skins](skins.md)                                        | Selecting a design for a build, authoring skin slots, and switching skins in Storybook.                                        |
| [Storybook](storybook.md)                                | Rendering Twig and custom element stories, using public helpers, and mixing authoring models.                                  |
| [Accessibility](accessibility.md)                        | Running Pa11y checks, choosing a WCAG preset, and interpreting reports and exit codes.                                         |
| [Project Structure And Output](project-structure.md)     | Configuring `src/components`, root `./components`, `variant.structureImplementations`, asset roots, and output paths.          |
| [Asset References](asset-references.md)                  | Referencing fonts, SVGs, images, and other files from project root or configured asset roots in Sass, CSS, and Twig.           |
| [Platform Adapters](platform-adapters.md)                | Understanding `none`, `wordpress`, `drupal`, platform resolution order, and Drupal SDC behavior.                               |
| [Extension Points](extension-points.md)                  | Adding Vite plugins, Tailwind CSS, Storybook preview overrides, and other framework tooling.                                   |
| [Develop Reporter](develop-reporter.md)                  | Reading `npm run develop` and `npm run build` output, project facts, compiled-file summaries, and verbosity controls.          |
| [Dependency Contract](dependency-contract.md)            | Understanding why generated themes rely on Core runtime dependencies and npm hoisting.                                         |
| [4.5.2 Dependency Review](dependency-review-4.5.2.md)    | Reviewing stable dependency updates, compatible major upgrades, and remaining upstream constraints.                            |
| [Security policy](../SECURITY.md)                        | Checking supported versions and reporting a vulnerability privately.                                                           |
| [5.0.0 Security Review](security-5.0.0.md)               | Reviewing packed consumer advisories, temporary exceptions, and the automated npm audit.                                       |
| [4.5.0 Security Review](security-4.5.0.md)               | Reviewing the 4.5.0 dependency findings, install approvals, and historical evidence.                                           |
| [Performance](performance.md)                            | Understanding sourcemaps, eager Twig imports, Tailwind scanning, copied files, and fixture validation.                         |
| [Native Twig Extensions](native-twig-extensions.md)      | Using `bem()`, `add_attributes()`, Storybook `include()`/`source()`, and `switch/case/default/endswitch` in Twig.js.           |
| [Twig/PHP Parity](twig-php-parity.md)                    | Checking which native Twig helpers match the pinned Drupal/Tools behavior and which cases need review.                         |
| [Working With Coding Agents](coding-agents.md)           | Using installed Emulsify tools safely and adding guidance to a theme or design system.                                         |
| [Component Inspector](component-inspector.md)            | Listing recognized Twig component templates, exact references, shorthand collisions, and expected output paths.                |
| [Project Audit](audit.md)                                | Running human or versioned JSON project audits and configuring CI failure thresholds.                                          |
| [Release Verification](release.md)                       | Running release checks, tarball smoke tests, and semantic-release dry runs before publishing.                                  |
| [Release Pull Request Review](release-review.md)         | Reviewing large release pull requests by independent API, runtime, consumer, accessibility, and release risks.                 |
| [Migration To 4.x](migration-4x.md)                      | Upgrading a pre-4.x/Webpack project while preserving existing structures.                                                      |
| [4.3.0 Release Notes](releases/4.3.0.md)                 | Reviewing the 4.3.0 scope, compatibility changes, public APIs, limitations, and verification evidence.                         |
| [4.3.1 Release Notes](releases/4.3.1.md)                 | Reviewing the 4.3.1 develop reporter changes, verbosity controls, and scope limits.                                            |
| [4.4.0 Release Notes](releases/4.4.0.md)                 | Reviewing asset resolution, safer audit fixes, incremental output, reporter changes, and release evidence.                     |
| [4.5.0 Release Notes](releases/4.5.0.md)                 | Reviewing the optional WCAG preset, completed accessibility reports, corrected Twig audits, and measured resolver improvement. |
| [4.5.0 Release Assessment](releases/4.5.0-assessment.md) | Checking the exact release boundary, automated evidence, sibling starter availability, and outstanding human decisions.        |
| [4.5.0 Performance](releases/4.5.0-performance.md)       | Comparing historical timings for project audits, Twig lookup, and accessibility scans.                                         |
| [4.5.0 Verification](releases/4.5.0-verification.md)     | Reviewing the September 8 release preparation checks and their limits.                                                         |
| [4.5.2 Release Notes](releases/4.5.2.md)                 | Reviewing the production-build banner and compiled-file summary correction.                                                    |
| [4.6.0 Release Notes](releases/4.6.0.md)                 | Reviewing new extension points, Storybook and audit improvements, dependency updates, and upgrade guidance.                    |
| [4.6.1 Release Notes](releases/4.6.1.md)                 | Checking how Drupal projects with declared roots gain complete SDC directories alongside split output.                         |
| [5.0.0 Release Notes](releases/5.0.0.md)                 | Reviewing breaking changes, public imports, upgrades and security in Core 5.                                                   |
| [5.0.0 Verification](releases/5.0.0-verification.md)     | Checking the two Node targets, package decisions, downstream snapshots and outstanding release work.                           |
