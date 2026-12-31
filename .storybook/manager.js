/** @file Storybook manager bootstrap and theme selection. */

import { addons } from 'storybook/manager-api';
import emulsifyTheme, { isEmulsifyTheme } from './emulsifyTheme.js';

const scrollArea =
  '#storybook-explorer-tree [data-testid="sidebar-scroll-area"]';

// Storybook 11 measures virtual rows in fixed 28px slots. Share the unscaled
// scroll position with CSS so long trees render the right range after zoom.
function trackTreeScroll({ target }) {
  if (target.matches?.(scrollArea)) {
    target.style.setProperty('--tree-scroll', `${target.scrollTop}px`);
  }
}

// React Aria and Storybook both reposition a newly focused virtual row.
// Wait for both layouts and only correct keyboard jumps. Rows also remount
// during wheel scrolling, when focus must not pull the user back.
function revealFocusedRow({ target }) {
  const area = target.closest(scrollArea);
  if (!area) return;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!area.contains(active) || !active.matches('[data-item-id]')) return;
      const row = active.getBoundingClientRect();
      const view = area.getBoundingClientRect();
      if (row.top < view.top - 1 || row.bottom > view.bottom + 1) {
        active.scrollIntoView({ block: 'nearest' });
      }
    });
  });
}

// Storybook 11 keeps React Aria's outside-press handler until the exit ends.
// Exempt just the restored menu button for pointerdown, before document capture
// can swallow its click. Storybook still handles the tap and opens the menu.
function allowMenuPress({ target }) {
  if (!document.getElementById('storybook-mobile-addon-panel')) return;
  const menu = target.closest?.(
    '#root:not([inert]) [aria-label="Open navigation menu"]',
  );
  const marker = 'data-react-aria-top-layer';
  if (!menu || menu.hasAttribute(marker)) return;
  menu.setAttribute(marker, '');
  requestAnimationFrame(() => menu.removeAttribute(marker));
}

window.addEventListener('pointerdown', allowMenuPress, true);

function applyTheme(customTheme) {
  const theme =
    customTheme && Object.keys(customTheme).length
      ? customTheme
      : emulsifyTheme;
  if (isEmulsifyTheme(theme)) {
    window.addEventListener('scroll', trackTreeScroll, {
      capture: true,
      passive: true,
    });
    document.addEventListener('keydown', revealFocusedRow, true);
  } else {
    document.documentElement.setAttribute('data-emulsify-custom-theme', '');
  }
  addons.setConfig({ theme });
}

// Installed projects can supply a full theme or a branded Emulsify theme.
import('../../../../config/emulsify-core/storybook/theme')
  .then(({ default: theme }) => applyTheme(theme))
  .catch(() => applyTheme());
