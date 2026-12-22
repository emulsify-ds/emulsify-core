# Upgrade from Emulsify Core 4.x to 5.x

Use these steps when evaluating the 5.0 draft in a generated theme or an existing project. For projects still on Core 3, follow the [4.x migration](migration-4x.md) first. The 5.0 draft still uses the existing release automation to assign the final package version.

## Upgrade the runtime

**Projects on Node.js 22 or 24 must upgrade to Node.js 26.13.0 or later.**
Core 5 uses the [same minimum](release-5.0.0-plan.md#node-26-floor) for
projects, development and release tooling because the release tools require
26.13.0. A default npm install may only warn on older versions, but an
engine-strict install rejects them.

Use a patched Node 26 LTS release locally, in containers, in CI and wherever
you build Storybook. Core contributors use the exact Node and npm versions
in `.nvmrc` and `package.json`.

Update Core and regenerate the consuming project's npm lockfile. Match any
Storybook packages the project manages directly to Core's exact Storybook
patch. The React/Vite framework needs TypeScript in JavaScript projects too.
Core supplies TypeScript 6.0 for the supported Storybook lint and server docgen
paths. Align any directly managed TypeScript dependency when using those tools.

If you use npm 12, the consuming project's install-script approvals govern its dependencies. Core's own approvals apply to the Core checkout. For Pa11y and browser checks, provision Chrome and set `PUPPETEER_EXECUTABLE_PATH`, or approve the relevant browser installer in the consuming project. [npm install-script configuration](https://docs.npmjs.com/using-npm/config/#allow-scripts)

## Drop duplicate tooling dependencies

Projects using Core's shared tooling can remove direct declarations for the
packages Core provides. Review [what to declare in a project](dependency-contract.md#what-to-declare-in-a-project)
for the packages your project needs to keep, including the optional Docs pair.
Regenerate the npm lockfile and rerun your build, Storybook, and test scripts
after editing `package.json`.

## Reading npm audit in an Emulsify project

Run `npm audit` to include development dependencies. Compare it with
`npm audit --omit=dev` to see what remains in the production dependency tree.
When you list Core in `dependencies`, npm counts its build and test tools there
even if your site serves only compiled CSS and JavaScript. Use
`npm explain <package>` (for example, `npm explain glob`) to trace each
installed version to the package that requested it.

Review proposed changes before running [`npm audit fix --force`](https://docs.npmjs.com/cli/v12/commands/npm-audit/).
It can go outside your declared ranges and downgrade a tool to an older
release with a different dependency tree. A project-wide [npm override](https://docs.npmjs.com/cli/v12/configuring-npm/package-json/#overrides)
such as `"glob": "^13.0.6"` also replaces Core's own `glob` 15 dependency
with an unsupported major. Check the [Core 5 consumer review](security-5.0.0.md)
and update the packages that introduce affected versions when compatible
releases are available.

## Update your Jest environment

Core now provides a Jest environment backed by jsdom 31 and drops its
dependency on `jest-environment-jsdom`. If your Jest configuration sets `testEnvironment` to `jsdom` or `jest-environment-jsdom`,
point it to Core's new environment. For Whisk themes, edit
`config/jest.config.js` and keep your other Jest settings.

```diff
-  testEnvironment: 'jsdom',
+  testEnvironment: '@emulsify/core/jest-environment-jsdom',
```

After installing Core 5, preview the audit's changes from your project root,
then apply them.

```sh
npx --no-install emulsify-audit --fix --dry-run
npx --no-install emulsify-audit --fix
```

The audit rewrites either old value when it appears as a literal in the Jest
configuration. Update computed settings manually. If your project declared
`jest-environment-jsdom` solely for this setting, remove that dependency and
regenerate the lockfile. Rerun your Jest suite to verify the updated
configuration and DOM behavior.

## Prepare Storybook projects

Run the readiness audit with Core 4.6 before upgrading. See the [readiness findings](audit.md#storybook-11-readiness) for what the scan checks.

```sh
npx --no-install emulsify-audit --storybook-11 --json
```

- Remove `--no-open` from `storybook dev` scripts. Storybook 11 leaves the browser closed by default.
- Move toolbar defaults from `globalTypes.<name>.defaultValue` to `initialGlobals` in the project preview override. Put the starting viewport in `initialGlobals.viewport.value` and use Storybook's built-in viewport.
- Move `parameters.options.storySort` to main's `storySorts` and `parameters.componentSubtitle` to `parameters.docs.subtitle` where used. Set story argument defaults in `args` and migrate CSF2 story annotations to CSF3.
- Check third-party addons for Storybook 11 support. Exercise custom manager CSS and controls in a current supported browser. Check docgen, links, themes, and accessibility rules in the actual stories that use them. [Upstream migration guide](https://github.com/storybookjs/storybook/blob/v11.0.5/MIGRATION.md#from-version-10x-to-1100)

For example, keep toolbar choices in `globalTypes` and export their initial values separately from `config/emulsify-core/storybook/preview.js`.

```js
export const globalTypes = {
  theme: { toolbar: { items: ['light', 'dark'] } },
};

export const initialGlobals = {
  theme: 'light',
  viewport: { value: 'mobile1', isRotated: false },
};
```

Run your normal build and Storybook scripts, verify existing story IDs and controls, and repeat the audit. See [Storybook overrides](extension-points.md#storybook-main-overrides-and-addons) and [skins](skins.md) for the project-provided skin toolbar.

## Simplify Storybook branding

If you copied the manager palette to change the project title, logo or
link, replace it with [`createEmulsifyTheme()`](storybook.md#use-your-project-brand)
in `config/emulsify-core/storybook/theme.js`. Remove any duplicated manager
styles from `manager-head.html`. Existing complete themes still work without
changes.

## Place skin modules beside slots

Existing skin packages still work. To move a module beside its slot, put it
in `skins/<skin>/` under the slot's directory and update the module's
relative Sass imports. Keep the skin's `skin.json`, shared Sass, tokens
and assets in the package. Keep one copy of each module for a given skin
and slot. See [where skin modules live](skins.md#where-skin-modules-live).

## Update library paths

For non-component structure roots, change library references from
`dist/css/<path>/` and `dist/js/<path>/` to `dist/<root>/` plus the path
inside the root. With fallback discovery, `src/foundation/type.scss` now
builds to `dist/foundation/type.css` instead of `dist/global/foundation/css/type.css`.

Storybook styles and scripts now build under `dist/storybook/<root>/`. Mark
Storybook-only roots with `"storybook": true` or select files with an array
of [root-relative globs](project-structure.md#variantstructureimplementations).
Remove any steps that copy MDX into the application. Core no longer copies
`.mdx` files from any root.

## Check Drupal SDC output

Drupal SDC builds stage component files under `dist/components/` and finish
with the component files under root `./components/`. This applies to
directories with `*.component.yml` in projects with declared structure
roots. Remove deployment copy steps that assembled those component
directories from split output.

If a declared source root is `./components/`, contains it, or sits inside it,
Core emits one warning and keeps the previous split layout for the whole
project. To enable mirroring, move authored components to `src/components/`
and update their structure declaration. Move any other overlapping source
roots to separate directories. Run the build and update any project-owned
Drupal libraries that point to the old split component CSS or JS paths. See
the [output path matrix](project-structure.md#output-path-matrix).

## Migrate lint extensions

The shared ESLint 10 config keeps the `import/*` rule IDs. Projects that set `import/ignore` or `import/resolver` in their own flat config should migrate those settings to `import-x/ignore` and `import-x/resolver`. The shared lint configuration uses ESLint's JavaScript parser. If a project overrides it or imports `@babel/eslint-parser` directly, declare a parser that supports the project's own syntax and ESLint version.

Stylelint 18 projects using `stylelint-selector-bem-pattern` can replace that plugin entry with `@emulsify/core/stylelint/selector-bem-pattern`. Remove the old plugin dependency if the project declared it directly. Keep your existing `plugin/selector-bem-pattern` rule options.

```json
{
  "plugins": ["@emulsify/core/stylelint/selector-bem-pattern"],
  "rules": {
    "plugin/selector-bem-pattern": { "preset": "bem" }
  }
}
```

The BEM rule remains opt-in. The shared `emulsify/structure-skin` rule checks a separate concern and applies to the paths described in the [skins guide](skins.md).
