# Optional WCAG 2.2 Accessibility Checks

Core 4.5 provides an optional preset for the Pa11y axe runner. Add this to an
existing theme's `config/emulsify-core/a11y.config.js` to opt in:

```js
import wcag22 from '@emulsify/core/a11y/wcag22';

export default wcag22;
```

Run the theme's existing `npm run a11y` command. No theme regeneration,
runtime change, or configuration migration is required. Consumers that do
not import the preset retain their existing rule selection.

By default, Core scans only stories discovered in the built Storybook's
`.out/index.json`. It skips Docs pages. To add story IDs, set `components`
in `config/emulsify-core/a11y.config.js`. Set `discoverStories: false` to
scan only the IDs in that list.

Each run attempts every selected story within the configured concurrency limit.
Reports appear in story order, including completed scans when another browser
check fails. Failed checks identify the story ID, requested URL, and original
error details. The final summary separates attempted stories, clean scans,
scans with reportable findings, and execution failures. Ignored findings do not
count as reportable findings, and failed checks do not count as clean scans.

Reportable findings or execution failures produce a nonzero exit status. The
runner finishes its checks before closing the temporary Storybook server.

## Storybook Manager Check

Core checks its built manager in both Node jobs of the
[release-readiness matrix](release.md#jobs-ci-runs) and during
`npm run release:verify`. To repeat the check locally, run
`npm run storybook-build` and then
`node scripts/test-storybook-manager.js` with Chrome available to Puppeteer.

The check exercises the sidebar, search, toolbar and Controls at 1280×800
and 390×844. It checks that the manager CSS rules match, hover differs from
selection, keyboard focus is visible and targets are large enough. It runs
axe's color contrast and target size rules on the manager.

At desktop width the check also opens Settings, hovers the Interactions
help link and expands a passing Accessibility result. It checks the active
toggle labels and the theme's white-on-blue color pair for the optional
Controls JSON editor's Save button against a 4.5:1 minimum. The story
iframe is outside this check. Continue to test project stories and
optional Docs pages separately, including manual keyboard and visual review.

## Browser Lifecycle

Core launches one browser for the run using Pa11y's version of Puppeteer and the
project's existing `pa11y.chromeLaunchConfig` settings. Each story gets its own
page, and `concurrency` still limits how many checks run at once. With the
default temporary browser profile, each page gets an isolated browser context
so cookies and local storage stay separate between stories. A project that
supplies `pa11y.browser` manages that browser's lifecycle.

If a Core-owned browser disconnects, affected checks appear as execution
failures. Core launches up to one replacement for the remaining stories and
closes the browsers it started after all checks finish.

## Linux Browser Dependencies

Pa11y 10 uses Puppeteer's Chrome browser. Linux hosts and containers also need
Chrome's system libraries, including NSS, GTK, GBM, X11 and audio libraries.
Downloading the browser through npm does not install those operating-system
packages. On Debian/Ubuntu, run Puppeteer's installer as root in the container
or image build:

```sh
npx puppeteer browsers install chrome --install-deps
```

For other distributions and missing-library diagnostics, follow
[Puppeteer's Linux troubleshooting guide](https://pptr.dev/troubleshooting#chrome-doesnt-launch-on-linux).
Use the container's package manager or image configuration to keep those
libraries installed; consumer npm overrides do not provide them.

## Enabling WCAG 2.2 Rules

The preset supplies `pa11y.rules: ['target-size']`. Core merges those Pa11y
options with its shared defaults, preserving the existing actions, axe
runner, report filters, and story discovery configuration. If a project
already exports accessibility settings, retain them and add the preset's
rules to its `pa11y` object:

```js
import wcag22 from '@emulsify/core/a11y/wcag22';

export default {
  concurrency: 2,
  pa11y: {
    ...wcag22.pa11y,
    // Keep the project's other Pa11y options here.
  },
};
```

Existing override behavior is unchanged: `pa11y.rules` arrays replace rather
than concatenate. If a project already sets that array, include its existing
rule IDs alongside `...wcag22.pa11y.rules`. Projects that override
`pa11y.runners` must retain `axe` to use this preset.

## Scope and Limitations

Pa11y 10's [axe runner](https://github.com/pa11y/pa11y/blob/10.0.0/lib/runners/axe.js)
selects WCAG 2.0 and 2.1 tags by default. It enables additional rule IDs through
its `rules` option. The preset adds the rules supported under axe's `wcag22a`
and `wcag22aa` tags. In the reviewed locked tree, Pa11y resolves axe-core 4.13.0
and Core resolves 4.14.1. Both runtimes expose only
`target-size` for those tags; the [Core root version's supported list](https://github.com/dequelabs/axe-core/blob/v4.14.1/doc/rule-descriptions.md#wcag-22-level-a--aa-rules)
records that scope. Tests check both resolved runtimes. The list is explicit
so a dependency update cannot silently add new rules to the preset.

This closes a rule-selection gap: Storybook already requests `wcag22aa`,
while the default Pa11y axe selection omits it. The synthetic failing fixture
demonstrates that testing gap; it does not identify a defect in a shipped Core
component.

The rule checks aspects of [WCAG 2.2 SC 2.5.8, Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).
The criterion generally calls for targets at least 24 by 24 CSS pixels, with
exceptions for sufficient spacing, equivalent controls, inline text targets,
unmodified user-agent controls, and essential presentation. Evaluate the
criterion and its exceptions in the actual interface before deciding on a fix.

Automated rules do not establish complete WCAG conformance. Manual testing,
including keyboard access, focus behavior, and assistive technology, remains
necessary.

## Packed Consumer Verification

```sh
npm run fixtures:consumer -- --fixture whisk-drupal
```

The fixture installs Core's tarball and imports the public preset through
`@emulsify/core/a11y/wcag22`. It runs the installed accessibility command
against two synthetic adjacent buttons: 10 by 10 CSS pixel targets pass under
the unchanged default selection, fail with `target-size` after opting in, and
pass after both targets are enlarged to 24 by 24 CSS pixels. It repeats the
default scan after opting in to guard against shared-default mutation. The
existing Storybook axe and shadow-root checks remain in place.
