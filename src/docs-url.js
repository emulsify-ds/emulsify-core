/** @file Link diagnostics to the documentation for the installed Core release. */

import core from '../package.json' with { type: 'json' };

export function coreDocsUrl(page) {
  return `https://github.com/emulsify-ds/emulsify-core/blob/v${core.version}/docs/${page}`;
}
