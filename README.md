![Emulsify Core Design System](https://github.com/emulsify-ds/.github/blob/6bd435be881bd820bddfa05d88905efe29176a0a/assets/images/header.png)

# Emulsify Core

An open-source foundation for building design systems across component
libraries, CMS themes, Storybook, and the handoff between design and
development.

**Emulsify Core** provides shared [Vite](https://vite.dev/) build configuration
and a [Storybook](https://storybook.js.org/) workspace for component-driven
development with Twig, React, and autonomous custom elements.

## Quick start

Start in an **empty directory** with Node.js 26.13.0 or later, npm and a
POSIX shell. Paste the block below to create a project with one Twig story.
It writes `package.json` and `project.emulsify.json` in the current directory.

The install uses `@emulsify/core@^5` from npm by default. To try a local
build before publication, first set `export CORE_PACKAGE=/absolute/path/to/emulsify-core-5.0.0.tgz`.

```sh
cat > package.json <<'JSON'
{
  "name": "example-library",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "vite build --config node_modules/@emulsify/core/config/vite/vite.config.js",
    "vite": "vite build --watch --config node_modules/@emulsify/core/config/vite/vite.config.js",
    "storybook": "storybook dev -c node_modules/@emulsify/core/.storybook -p 6006",
    "storybook-build": "npm run build && storybook build -c node_modules/@emulsify/core/.storybook -o .out",
    "develop": "concurrently --raw --no-shell npm:vite npm:storybook",
    "audit": "emulsify-audit",
    "audit:twig-stories": "emulsify-audit-twig-stories"
  }
}
JSON

cat > project.emulsify.json <<'JSON'
{
  "project": {
    "platform": "none",
    "name": "Example library",
    "machineName": "example_library"
  }
}
JSON

mkdir -p src/components/greeting
cat > src/components/greeting/greeting.twig <<'TWIG'
<p class="greeting">Hello, {{ name }}!</p>
TWIG

cat > src/components/greeting/greeting.scss <<'SCSS'
.greeting {
  color: #00405b;
  font-size: 1.5rem;
}
SCSS

cat > src/components/greeting/greeting.stories.js <<'JS'
import { renderTwig } from '@emulsify/core/storybook';
import greeting from './greeting.twig';

export default {
  title: 'Components/Greeting',
  render: renderTwig(greeting),
  args: { name: 'Emulsify' },
  argTypes: { name: { control: 'text' } },
};

export const Default = {};
JS

npm install "${CORE_PACKAGE:-@emulsify/core@^5}"
npm run storybook-build
npm run audit
```

The build writes `greeting.twig` and `css/greeting.css` under
`dist/components/greeting/` and builds a static Storybook in `.out/`.
The audit should report no findings. Start the watch build and Storybook
together with the following command.

```sh
npm run develop
```

Open [Storybook](http://localhost:6006/) and select **Components → Greeting → Default**.
You should see **Hello, Emulsify!** in blue. In the Controls panel, set
`name` to `Core` to see **Hello, Core!** Press Ctrl+C to stop both processes.
Run `npm run build` when you only need the application files.

## Upgrading to 5.x

Follow the [5.x migration guide](docs/migration-5x.md) for the Node.js and
Storybook requirements. After installing Core 5, run this command from your
project root to preview the suggested edits without changing any files.

```sh
npx --no-install emulsify-audit --fix --dry-run
```

See the [5.0.0 release notes](docs/releases/5.0.0.md) for breaking changes
and [Skins](docs/skins.md) for switching designs in Storybook.

## How Emulsify Core Works

Emulsify Core is the shared frontend layer for Emulsify projects. It gives teams
one place to build, document, and test components while leaving platform-specific
implementation details where they belong.

- Vite builds project JavaScript, Sass/CSS, Twig templates, component metadata,
  and static component assets.
- Storybook runs on the React/Vite framework.
- Twig files render in React-based Storybook through `renderTwig()`.
- React components render through Storybook's standard React support.
- Autonomous custom elements render in Storybook through
  `renderWebComponent()`.
- Twig, React, and custom element stories can live together in one Storybook
  workspace.
- `project.emulsify.json` is the source of truth for platform and structure
  configuration.
- Platform adapters control CMS-specific behavior instead of assuming it
  globally.

## Node.js Runtime Policy

- Emulsify Core 5 requires Node.js 26.13.0 or later. The release toolchain
  requires this minimum.
- Contributors use Node.js 26.15.1 from `.nvmrc` and npm 12.2.3 from
  `package.json#packageManager`.
- Release-readiness CI runs on Node.js 26.13.0 and 26.15.1. Other Core CI and
  release jobs read `.nvmrc`.

## Project Evolution

Emulsify Core began as shared Webpack and Storybook tooling, adopted ESM in
3.x, and moved to Vite and React/Vite Storybook in 4.x. The current project
model supports CMS themes, standalone component libraries, and mixed Twig,
React, and custom element Storybook workspaces.

See [Version Evolution](docs/version-evolution.md) for major-version history
and [release records](docs/README.md#release-records) for changes and verification by version.

The [compatibility and support policy](docs/version-evolution.md#compatibility-and-support-policy)
separates current requirements and the 5.x and 4.x compatibility rules from
maintenance promises. Pending decisions live in the
[maintainer register](docs/maintainer-decisions.md).

## Authoring Models

Emulsify Core supports Twig and React authoring workflows plus a focused
Storybook adapter for web components built with autonomous custom elements. The
right choice depends on how the design system will be used.

- Use Twig for CMS themes and server-rendered template systems. Drupal has a
  Drupal-specific adapter, and WordPress/Timber projects can use the
  intentionally neutral `wordpress` adapter. WordPress runtime integration
  belongs in `emulsify-wordpress-theme`.
- Use React for standalone UI libraries, application components, or projects
  that already use React.
- Use web components built with autonomous custom elements for
  framework-neutral browser components that fit the adapter's documented
  property, attribute, default-slot, and native event boundaries.
- Use mixed authoring when a design system needs to document CMS-rendered,
  framework-rendered, and framework-neutral components in the same Storybook
  instance.

See [Component Authoring](docs/component-authoring.md) for Twig, React, custom
element, mixed Storybook, and shared Sass examples.

## Installation And Project Setup

### Manual Setup With npm

For an existing project, run `npm install @emulsify/core@^5` and merge
the scripts and project settings from the [quick start](#quick-start)
into your existing files. Preserve your platform, source roots and any
custom scripts. If assets live outside the default directories, list them
in [`assets.roots`](docs/project-structure.md#asset-roots) in
`project.emulsify.json`.

### Streamlined Setup With Emulsify CLI

Use the [Emulsify CLI](https://github.com/emulsify-ds/emulsify-cli) when you
want a starter-driven setup with project scaffolding, starter hooks, system
installation, and component generation.

Install the CLI globally:

```sh
npm install -g @emulsify/cli
```

Then initialize a project from a starter:

```sh
emulsify init "My Project" ./path/to/projects --platform none
```

Install `@emulsify/cli` globally or directly to run `emulsify init` before
a project exists. Once you install Core 5 with npm, Core's `@emulsify/cli`
dependency also provides a project-local `emulsify` command. Run
`npx --no-install emulsify --help` from the project root to see its commands.

The CLI supports built-in `drupal`, `wordpress`, and `none` platforms. It can
create starter projects, install component systems, list available components,
install system components, and generate local components. The starter owns the
project structure and scripts; Emulsify Core still provides the shared build and
Storybook foundation underneath.

## Documentation

Core installs eight project guides in `node_modules/@emulsify/core/docs/`.
Start with [Working with coding agents](docs/coding-agents.md) for commands,
expected results and a block to copy into your project's `AGENTS.md`.
The [documentation index](docs/README.md) groups guides by task and keeps
release records together.

| Topic                                                     | Use This When                                                                                                     |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| [Version Evolution](docs/version-evolution.md)            | Understanding how Emulsify Core has evolved across major releases.                                                |
| [5.x Migration](docs/migration-5x.md)                     | Updating project dependencies, configuration, stories, and build paths for Core 5.                                |
| [Component Authoring](docs/component-authoring.md)        | Choosing Twig, React, custom element, or mixed Storybook authoring and comparing component examples.              |
| [Skins](docs/skins.md)                                    | Authoring skin slots, selecting a skin for a build, and switching skins in Storybook.                             |
| [Storybook](docs/storybook.md)                            | Rendering Twig and custom element stories, using Storybook helpers, and mixing authoring models.                  |
| [Accessibility](docs/accessibility.md)                    | Running Pa11y checks, choosing a WCAG preset, and interpreting reports.                                           |
| [Project Structure And Output](docs/project-structure.md) | Configuring `src/components`, root `./components`, `variant.structureImplementations`, and expected output paths. |
| [Platform Adapters](docs/platform-adapters.md)            | Understanding `none`, `wordpress`, `drupal`, platform resolution order, and Drupal SDC behavior.                  |
| [Extension Points](docs/extension-points.md)              | Adding Vite plugins, Tailwind CSS, Storybook preview overrides, and other framework tooling.                      |
| [Dependency Contract](docs/dependency-contract.md)        | Understanding why generated themes rely on Core runtime dependencies and npm hoisting.                            |
| [5.0.0 Security Review](docs/security-5.0.0.md)           | Reviewing consumer advisories, temporary exceptions, and automated npm audit checks.                              |
| [Performance](docs/performance.md)                        | Understanding sourcemaps, eager Twig imports, Tailwind scanning, copied files, and fixture validation.            |
| [Native Twig Extensions](docs/native-twig-extensions.md)  | Using `bem()`, `add_attributes()`, and `switch/case/default/endswitch` in Twig.js.                                |
| [Working With Coding Agents](docs/coding-agents.md)       | Inspecting an Emulsify project, capturing build logs, and giving agents project-specific guidance.                |
| [Component Inspector](docs/component-inspector.md)        | Listing recognized Twig component templates, exact references, shorthand collisions, and expected output paths.   |
| [Project Audit](docs/audit.md)                            | Running human or versioned JSON project audits and configuring CI failure thresholds.                             |
| [Release Verification](docs/release.md)                   | Running release checks, tarball smoke tests, and semantic-release dry runs before publishing.                     |
| [Release Pull Request Review](docs/release-review.md)     | Reviewing large release pull requests by independent API, runtime, consumer, accessibility, and release risks.    |
| [Migration To 4.x](docs/migration-4x.md)                  | Upgrading a pre-4.x/Webpack project while preserving existing structures.                                         |
| [Release records](docs/README.md#release-records)         | Finding release notes, reviews and verification reports by version.                                               |

## Known Limitations

Emulsify Core is intentionally focused on the shared build and Storybook layer.
Some integration work still belongs to the project, starter, theme, or platform
package using it.

- Implemented platform adapters are `none`, `wordpress`, and `drupal`. The
  `wordpress` adapter is intentionally neutral: it supports Core Twig authoring,
  Storybook, Vite, `bem()`, `add_attributes()`, `include()`, and `source()`, but
  it does not emulate WordPress or Timber PHP runtime behavior. Runtime
  integration belongs in `emulsify-wordpress-theme`. See
  [Platform Adapters](docs/platform-adapters.md).
- Storybook eagerly imports compiled Twig modules for synchronous rendering,
  while raw Twig and text asset sources load lazily when `source()` requests
  them. Large Twig libraries should still keep Storybook source roots
  intentional. See [Performance](docs/performance.md).
- Put Vite plugins in `config/emulsify-core/vite/plugins.*`, Storybook
  overrides in `config/emulsify-core/storybook/`, and accessibility settings
  in `config/emulsify-core/a11y.config.js`. Register project Twig functions
  and filters in `config/emulsify-core/twig/extensions.js` for Storybook.
  Register their equivalents separately in your CMS. See
  [Extension Points](docs/extension-points.md).
- Webpack-specific customizations must be migrated manually to Vite plugins or
  `extendConfig()`. See [Migration](docs/migration-4x.md).
- Drupal SDC mirroring only applies when the Drupal adapter and SDC settings are
  enabled. `none` and `wordpress` projects should expect output to remain in
  `dist/`. See [Platform Adapters](docs/platform-adapters.md).
- Generated themes that depend only on `@emulsify/core` assume npm's flat
  `node_modules` hoisting for script binaries and shared config packages. pnpm's
  isolated linker and Yarn Plug'n'Play are unsupported for that one-dependency
  generated-theme pattern unless the consuming project declares each tool
  package itself. See [Dependency Contract](docs/dependency-contract.md).
- The Storybook renderer for custom elements supports autonomous custom elements,
  light DOM children for an unnamed default slot, and explicitly mapped native
  events. It does not provide a named-slot composition API or support
  customized built-in elements. See
  [Storybook](docs/storybook.md#known-limitations).

## Supported Project Shapes

Emulsify Core is designed to meet projects where they are. These project shapes
are supported:

- Drupal SDC projects using `src/components`.
- `none` platform Twig projects using `src/components`.
- `wordpress` platform Twig projects using `src/components`.
- Root `./components` projects.
- Projects using multiple `variant.structureImplementations`.
- Mixed Storybook projects with Twig, React, and custom elements.

WordPress and Timber projects should use `platform: "wordpress"` when they want
Core's neutral WordPress adapter. The adapter keeps output in `dist/`, loads
Storybook CSS from `dist/**/*.css`, and leaves WordPress runtime behavior to
`emulsify-wordpress-theme`.

## Public Imports

Emulsify Core exposes stable public package paths so consuming projects do not
need to reach into internal files:

```js
import { renderTwig } from '@emulsify/core/storybook';
import {
  defineCustomElement,
  renderWebComponent,
} from '@emulsify/core/storybook';
import { registerTwigExtensions } from '@emulsify/core/extensions/twig';
import { defineReactExtension } from '@emulsify/core/extensions/react';
```

`defineReactExtension` is reserved for future React extension support. It
currently returns the input unchanged. Adopting the import path is safe; the
runtime is intentionally a no-op until the registry lands. See
[Extension Points](docs/extension-points.md#public-imports).

Vite consumers can import the shared config from `@emulsify/core/vite`, public
Vite plugin helpers from `@emulsify/core/vite/plugins`, and platform adapter
helpers from `@emulsify/core/vite/platforms`.

Import the shared flat config from `@emulsify/core/eslint`, extend
`@emulsify/core/stylelint` in your Stylelint config, and import
`@emulsify/core/prettier` as JSON. See the
[lint and formatting examples](docs/extension-points.md#eslint-stylelint-and-prettier).

`defineCustomElement()` and `renderWebComponent()` use the existing
`@emulsify/core/storybook` entry point; they do not require a dedicated package
subpath. The generated Twig asset-source runtime is internal and is not a
public package export.

## Contributing

For repository setup, test selection, and pull requests, see the
[contributing guide](docs/contributing.md).

Contributions should keep the codebase clear for the next person working in it.
Maintained JavaScript source, config, scripts, and tests should use consistent
comments:

- Start each maintained JS file with a short JSDoc file block that explains the file's responsibility.
- Use JSDoc blocks for exported functions, complex helpers, and public contracts.
- Use `//` comments for local intent, compatibility behavior, and non-obvious edge cases.
- Keep comments concise and factual. Prefer explaining why behavior exists instead of restating the code.
- Use YAML or shell comments in workflow, hook, and fixture files where the format supports comments.

Do not add comments to JSON files, lockfiles, binary assets, generated output,
legal documents, or dependency files. Those formats either do not support
comments or should remain exact artifacts.

Please also follow the issue template and pull request templates provided.
Use the issue links below for ordinary bugs and feature requests.
For vulnerabilities, follow the [private reporting instructions](SECURITY.md#report-a-vulnerability-privately).
Keep sensitive details out of public issues.

1. [Emulsify Drupal](https://github.com/emulsify-ds/emulsify-drupal/issues)
2. [Emulsify Tools (Drupal module)](https://www.drupal.org/project/issues/emulsify_tools)

## Links

- [Emulsify Homepage](https://www.emulsify.info/)
- [Storybook Demo](http://storybook.emulsify.info/)
- [Code of Conduct](https://github.com/emulsify-ds/emulsify-drupal/blob/master/CODE_OF_CONDUCT.md)

## License

Emulsify Core is free software. You can redistribute it and change it under
the terms of the [GNU General Public License](LICENSE), version 2 or, at your
option, any later version. The SPDX identifier is `GPL-2.0-or-later`.

Two bundled files carry their own notices.

- [Mona Sans](.storybook/brand/MonaSans-Roman.woff2) uses the SIL Open Font
  License 1.1. See [`.storybook/brand/OFL.txt`](.storybook/brand/OFL.txt).
- [`config/vite/plugins/sass-glob-import.js`](config/vite/plugins/sass-glob-import.js)
  adapts `@mlnop/vite-plugin-sass-glob-import`. Its header contains the MIT
  license and copyright notice.

## Author

Emulsify&reg; is a product of [Four Kitchens](https://fourkitchens.com).
