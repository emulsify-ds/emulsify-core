# Skins

A skin supplies the design declarations for a project's Sass slots. The same
component structure can ship with different styling without changing the
component's stylesheet entry or markup.

## Skin packages

Use `src/skins/` when the project has a `src/` directory. Otherwise, use
`skins/` at the project root. Each skin is a subdirectory with a
`skin.json` whose `name` matches the folder name. The `label` is what
Storybook previews can show to users. It defaults to the name. Use
`extends` to inherit from one other installed skin.

```text
src/
  components/
    status-marker/
      status-marker.scss
      _status-marker-structure.scss
      _status-marker-skin.scss
      skins/
        dusk/
          _status-marker-skin.scss
  skins/
    skins.json
    classic/
      skin.json
      components/status-marker/_status-marker-skin.scss
    dusk/
      skin.json
      lib/
      tokens/
      assets/
```

This `src/skins/dusk/skin.json` lets Dusk inherit from Classic.

```json
{
  "name": "dusk",
  "label": "Dusk",
  "extends": "classic"
}
```

Core reads `name`, `label` and `extends`. Fields such as `description`,
`assets` and `hooks` are available for other tooling. Keep each skin's
`skin.json`, shared Sass in `lib/`, tokens and assets in its package. Core
uses beside modules only for installed skins.

## Choose the active skin

Core uses the following order to select a skin.

1. The `EMULSIFY_SKIN` environment variable.
2. `system.skin` in `project.emulsify.json`.
3. `default` in the skins directory's `skins.json`, such as `{ "default": "classic" }`.
4. The only installed skin, when exactly one is installed.
5. `none`.

For example, add `"system": { "skin": "dusk" }` to your project configuration
to select Dusk. Run `EMULSIFY_SKIN=classic npm run build` to use Classic for a
single build. Set a selection to the reserved name `none` to compile slots
as empty stylesheets.

## Write a slot

Load the shared structure first, followed by the slot.

```scss
// src/components/status-marker/status-marker.scss
@use 'status-marker-structure';
@use 'status-marker-skin';
```

The slot forwards exactly one module. Use a slash-separated path from the
source root (`src/` in this example) and omit the Sass partial's underscore
and extension.

```scss
// src/components/status-marker/_status-marker-skin.scss
@forward 'emulsify-skin:components/status-marker/status-marker-skin';
```

## Where skin modules live

For each skin in the `extends` chain, starting with the active skin, Core
checks two locations in order.

1. `skins/<skin>/` beside the slot, using the last segment of its URL path.
2. The full slot URL path under that skin's package.

For the status marker above, Core checks
`src/components/status-marker/skins/dusk/` for `status-marker-skin`, then
`src/skins/dusk/components/status-marker/`. If Dusk has neither module, Core
checks the same two locations for Classic. Both locations use Sass's
partial, plain-file and directory-index rules. An empty module ends the
search. A slot missing from the entire chain compiles to an empty
stylesheet.

Projects can mix the two layouts across slots. If a skin supplies the same
slot in both locations, Core fails the build and reports both paths.
A beside module's real path must stay inside its `skins/<skin>/` folder.

Core gets the beside folder from the file that loads the slot URL. When
Sass supplies no containing file URL, Core derives the folder from the
source root and the slot path. Within a skin module, use relative
`@use` and `@forward` paths. Reserve `emulsify-skin:` URLs for slots.
Adjust relative imports when moving a module. Sass loads a shared module
once when structure and skin refer to it through the same project path.

The `emulsify/structure-skin` Stylelint rule applies the skin declaration checks
to SCSS modules in either location.

For the rules governing which declarations belong in each file, see
[Structure And Skin Partials](component-authoring.md#structure-and-skin-partials).

## Use the Sass importer directly

Import these functions in Node from `@emulsify/core/skins`.

- `createSkinImporter({ projectDir, skin })` creates a Dart Sass importer.
  Pass a skin name or `'none'`, or omit `skin` for normal selection.
- `resolveActiveSkin(projectDir)` returns `{ name, source }`. The source is
  `'EMULSIFY_SKIN'`, `'system.skin'`, `'skins.json'`,
  `'only-installed'` or `'none'`.
- `listSkins(projectDir)` returns the installed skins, sorted by label.
  Each record includes `name`, `label` and `extends` when it has a parent.

For example, a project can compile its component styles in a Sass test.

```js
import { createSkinImporter } from '@emulsify/core/skins';
import * as sass from 'sass';

const { css } = sass.compile(
  'src/components/status-marker/status-marker.scss',
  {
    importers: [
      createSkinImporter({ projectDir: process.cwd(), skin: 'dusk' }),
    ],
  },
);
```

## Switch skins in Storybook

The `virtual:emulsify-skins` module exports the configured `activeSkin`
(a skin name or `'none'`), the installed `skins` sorted by label, and the
asynchronous `loadSkinStyles(name)` function. Each skin stylesheet pulls in
the modules for slots in the project's component roots, in slot path order.
Vite compiles them with the Storybook CSS pipeline. The function loads CSS text
on demand so the preview can apply and remove it when the selection changes.
Pass `'none'` to get an empty string. An unknown name rejects with the list
of installed skins.

The project supplies its own toolbar and decides how to apply the styles.
For the following example, build structure-only assets with
`EMULSIFY_SKIN=none npm run build`, then run `npm run storybook` as a separate
command so Storybook reads the configured skin. If you run Vite and
Storybook together, set the override only on the Vite build or watch command.
Stories that import Sass directly also need structure-only styles for this
example.

Add the toolbar in `config/emulsify-core/storybook/preview.js`.

```js
import { useEffect } from 'storybook/preview-api';
import { activeSkin, loadSkinStyles, skins } from 'virtual:emulsify-skins';

export const globalTypes = {
  skin: {
    toolbar: {
      title: 'Skin',
      items: [
        { value: 'none', title: 'Structure only' },
        ...skins.map(({ name, label }) => ({ value: name, title: label })),
      ],
    },
  },
};

export const initialGlobals = { skin: activeSkin };

export const decorators = [
  (Story, { globals }) => {
    useEffect(() => {
      if (globals.skin === 'none') return undefined;

      const style = document.createElement('style');
      document.head.append(style);
      loadSkinStyles(globals.skin)
        .then((css) => {
          style.textContent = css;
        })
        .catch((error) => console.error('Could not load the skin', error));

      return () => style.remove();
    }, [globals.skin]);

    return Story();
  },
];
```

## Troubleshooting

- **Unknown skin or parent.** Check the name against the installed names in
  the error. Verify that each named folder has a matching `skin.json` and
  that `extends` uses the parent's name.
- **Inheritance cycle.** Change the `extends` entries so following parents
  reaches a skin without a parent.
- **A skin stylesheet loads a skin URL.** Change the load inside the skin to
  a path relative to that file. Keep `emulsify-skin:` URLs in the source slots.
- **A slot emits no skin styles.** Check the requested path and file name
  against each skin in the chain, then verify which skin was selected.
- **Core reports two modules for a slot.** Choose one of the two paths named
  in the error for that skin and slot.
- **Sass finds multiple matches within one location.** Keep a single matching
  stylesheet there, or make the slot path more specific.
- **Storybook reports a restart is needed.** Restart the dev server after
  changing skin metadata, the selected skin or which files a skin provides.
  Editing an existing module in either location updates the stylesheets
  that load it.
