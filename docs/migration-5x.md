# Upgrade from Emulsify Core 4.x to 5.x

Use these steps when evaluating the 5.0 draft in a generated theme or an existing project. For projects still on Core 3, follow the [4.x migration](migration-4x.md) first. The 5.0 draft still uses the existing release automation to assign the final package version.

## Upgrade the runtime

Core 5 requires Node.js 26.13.0 or later. Use a patched Node 26 LTS release for local development and update the runtime in your containers, CI, and Storybook hosting. Core contributors use the exact Node and npm versions in `.nvmrc` and `package.json`.

Update Core and regenerate the consuming project's npm lockfile. If your project declares React and React DOM, keep their versions on the same major. Both are supported on 18 and 19. If it declares its own Storybook packages, align them with the exact Storybook 11 patch in Core. The React/Vite framework needs TypeScript in JavaScript projects too. Core supplies TypeScript 6.0 for the supported Storybook lint and server docgen paths. Align any directly managed TypeScript dependency when using those tools.

If you use npm 12, the consuming project's install-script approvals govern its dependencies. Core's own approvals apply to the Core checkout. For Pa11y and browser checks, provision Chrome and set `PUPPETEER_EXECUTABLE_PATH`, or approve the relevant browser installer in the consuming project. [npm install-script configuration](https://docs.npmjs.com/using-npm/config/#allow-scripts)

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

## Place skin modules beside slots

Existing skin packages still work. To move a module beside its slot, put it
in `skins/<skin>/` under the slot's directory and update the module's
relative Sass imports. Keep the skin's `skin.json`, shared Sass, tokens
and assets in the package. Keep one copy of each module for a given skin
and slot. See [where skin modules live](skins.md#where-skin-modules-live).

## Check Drupal SDC output

Drupal SDC builds stage component files under `dist/components/` and finish
with the component files under root `./components/`. This applies to
directories with `*.component.yml` in projects with declared structure
roots. Remove deployment copy steps that assembled those component
directories from split output. Files outside the component directories,
shared chunks, project assets, and Storybook styles keep their existing paths.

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
