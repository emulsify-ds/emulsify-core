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
    button/
      button.scss
      _button-structure.scss
      _button-skin.scss
  skins/
    skins.json
    classic/
      skin.json
      components/button/_button-skin.scss
    dusk/
      skin.json
      components/button/_button-skin.scss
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
`assets` and `hooks` are available for other tooling.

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

Each slot looks in the active skin first, then follows `extends` until it
finds a matching stylesheet. In the example, Dusk supplies its own button
styles and inherits any slots it leaves out from Classic. A slot missing
from the entire chain compiles to an empty stylesheet.

## Write a slot

Load the shared structure first, followed by the slot.

```scss
// src/components/button/button.scss
@use 'button-structure';
@use 'button-skin';
```

The slot forwards exactly one module. Use a slash-separated path from the
source root (`src/` in this example) and omit the Sass partial's underscore
and extension.

```scss
// src/components/button/_button-skin.scss
@forward 'emulsify-skin:components/button/button-skin';
```

Core resolves the path inside each skin with Sass's partial, extension and
directory index rules. Each slot loads only its matching module. Use relative
paths from the stylesheet that makes the request. A skin's
`components/button/_button-skin.scss` can load another stylesheet in the same skin with
`@use '../../base/base-skin';` or shared project Sass with
`@use '../../../../base';`. The same paths work when compiling Sass directly
or through Vite. Sass loads a shared module once when both structure and skin
refer to it through the same project path.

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

const { css } = sass.compile('src/components/button/button.scss', {
  importers: [createSkinImporter({ projectDir: process.cwd(), skin: 'dusk' })],
});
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
- **Sass finds multiple matches for a slot.** Keep a single matching
  stylesheet in each skin, or make the slot path more specific.
- **Storybook reports a restart is needed.** Restart the dev server after
  changing skin metadata, the selected skin or which files a skin provides.
  Editing an existing skin module updates the stylesheets that use it.
