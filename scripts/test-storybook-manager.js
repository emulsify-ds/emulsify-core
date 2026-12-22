#!/usr/bin/env node
/**
 * @file Exercise Core's built Storybook manager, independently of the stories.
 */
import { readFileSync } from 'node:fs';
import axe from 'axe-core';
import { launch } from 'puppeteer';
import { preview } from 'vite';
import { recordBrowserEvidence } from './lib/release-evidence.js';

const managerCss = readFileSync('.storybook/manager-head.css', 'utf8').trim();
const selected = '[data-nodetype="story"][aria-selected="true"]';
const other = '[data-nodetype="story"][aria-selected="false"]';
const search = '#storybook-explorer-searchfield';
const controls = '[role="tab"][data-key="addon-controls"]';
const failures = new Set();
const matched = new Set();
const rules = new Set();

// Use the browser's own CSS parser, including selector lists and nested groups.
// A pseudo-element's originating element must exist in at least one state.
function managerRules(source) {
  const style = [...document.querySelectorAll('style')].find((node) =>
    node.textContent.includes(source),
  );
  if (!source || !style?.sheet)
    throw new Error('Missing built manager-head.css');
  const selectors = [];
  function visit(list) {
    for (const rule of list) {
      if (rule.selectorText) {
        const selector = rule.selectorText.replace(/::[\w-]+/g, '');
        selectors.push([
          rule.selectorText,
          Boolean(document.querySelector(selector)),
        ]);
      }
      if (rule.cssRules) visit(rule.cssRules);
    }
  }
  visit(style.sheet.cssRules);
  return selectors;
}

// axe allows spacing exceptions. The design also requires explicit minima for
// controls and the actual rendered height of the virtualized sidebar rows.
function smallTargets() {
  const result = [];
  const targets = document.querySelectorAll(
    'a[href], button, input, select, textarea, [role="button"], [role="switch"], [role="option"], [role="tab"], [role="separator"][tabindex], [data-item-id], [tabindex="0"]',
  );
  for (const el of targets) {
    if (
      el.closest('[hidden], [inert]') ||
      !el.checkVisibility({ visibilityProperty: true })
    )
      continue;
    const rect = el.getBoundingClientRect();
    if (
      rect.bottom <= 0 ||
      rect.top >= innerHeight ||
      rect.right <= 0 ||
      rect.left >= innerWidth
    )
      continue;
    // Skip links are visually clipped until focused. Test them on keyboard entry.
    if (getComputedStyle(el).clip !== 'auto' && !el.matches(':focus')) continue;
    const row = el.matches('[data-item-id], [role="option"]');
    const button =
      el.matches('[role="tab"]') ||
      (el.matches('button, [role="button"], [role="switch"]') &&
        el.closest('[role="toolbar"], #storybook-panel-region'));
    const minWidth = button ? 32 : 24;
    const minHeight = el.matches('input[type="search"]')
      ? 36
      : row
        ? 32
        : minWidth;
    const height =
      row && getComputedStyle(el.parentElement).overflowY === 'hidden'
        ? Math.min(rect.height, el.parentElement.getBoundingClientRect().height)
        : rect.height;
    if (rect.width < minWidth || height < minHeight) {
      const name =
        el.getAttribute('aria-label') ||
        el.title ||
        el.id ||
        el.innerText.slice(0, 40);
      result.push(
        `${name} is ${rect.width}×${height}, needs ${minWidth}×${minHeight}`,
      );
    }
  }
  const reset = document.querySelector('[aria-label="Reset controls"]');
  const heading = document.querySelector(
    '.docblock-argstable th:last-child span',
  );
  if (reset && heading) {
    const action = reset.getBoundingClientRect();
    const text = heading.getBoundingClientRect();
    if (
      action.left < text.right &&
      action.top < text.bottom &&
      action.bottom > text.top
    ) {
      result.push('Reset controls overlaps the final Controls heading');
    }
  }
  return result;
}

async function checkRules(page) {
  for (const [selector, found] of await page.evaluate(
    managerRules,
    managerCss,
  )) {
    rules.add(selector);
    if (found) matched.add(selector);
  }
}

async function inspect(page) {
  // Let the manager finish focus, hover, and mobile drawer transitions.
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(requestAnimationFrame);
    const finite = document
      .getAnimations()
      .filter((a) => a.effect.getTiming().iterations !== Infinity);
    await Promise.allSettled(finite.map((a) => a.finished));
  });
  await checkRules(page);
  for (const problem of await page.evaluate(smallTargets))
    failures.add(problem);
  const violations = await page.evaluate(async () => {
    const { violations: results } = await window.axe.run(document, {
      iframes: false,
      runOnly: { type: 'rule', values: ['color-contrast', 'target-size'] },
    });
    return results.flatMap(({ id, nodes }) =>
      nodes.map(
        ({ target, failureSummary }) => `${id} ${target}: ${failureSummary}`,
      ),
    );
  });
  for (const problem of violations) failures.add(problem);
}

function appearance(row) {
  const style = getComputedStyle(row);
  return { tint: style.backgroundColor, weight: Number(style.fontWeight) };
}

async function checkSidebar(page) {
  await page.waitForSelector(selected, { visible: true });
  // Let the mobile drawer finish sliding before computing the pointer location.
  await inspect(page);
  await page.hover(other);
  await page.waitForSelector(`${other}:hover`);
  await inspect(page);
  const hovered = await page.$eval(other, appearance);
  const active = await page.$eval(selected, appearance);
  console.log(`Sidebar ${page.viewport().width}px`, {
    hovered,
    selected: active,
  });
  if (hovered.tint === active.tint || hovered.weight >= active.weight) {
    failures.add(
      'Selected sidebar row needs a distinct tint and heavier label than the hovered row',
    );
  }
  await page.keyboard.press('Tab');
  await page.focus(selected);
  await page.waitForSelector(`${selected}:focus-visible`);
  await inspect(page);
  const hasRing = await page.$eval(selected, (row) => {
    const style = getComputedStyle(row);
    return (
      style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= 2
    );
  });
  if (!hasRing)
    failures.add('Selected sidebar row lacks a visible 2px focus ring');
  await page.type(search, 'Card');
  await page.waitForSelector('[role="option"]', { visible: true });
  await page.keyboard.press('ArrowDown');
  await page.waitForSelector('[role="option"][aria-selected="true"]');
  await inspect(page);
}

async function tapMenuWhileClosing(page) {
  await page.evaluate(() => {
    document.addEventListener('click', () => performance.mark('close-panel'), {
      capture: true,
      once: true,
    });
  });
  await page.click('[aria-label="Close addon panel"]');
  // Inspect transient selectors before the dialog unmounts. A locator would
  // retry the tap until the panel had finished sliding out, masking missed taps.
  await checkRules(page);
  const { x, y, hittable, delay } = await page.evaluate(async () => {
    const [close] = performance.getEntriesByName('close-panel');
    const elapsed = () => performance.now() - close.startTime;
    await new Promise((resolve) => setTimeout(resolve, 50 - elapsed()));
    const menu = document.querySelector('[aria-label="Open navigation menu"]');
    if (!menu) throw new Error('Menu missing as the addon panel closes');
    if (!document.getElementById('storybook-mobile-addon-panel'))
      throw new Error('Missed the addon panel exit transition');
    const rect = menu.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const hittable = menu.contains(document.elementFromPoint(x, y));
    menu.addEventListener('touchstart', () => performance.mark('menu-tap'), {
      once: true,
    });
    return { x, y, hittable, delay: Math.round(elapsed()) };
  });
  await page.touchscreen.tap(x, y);
  const received = await page.evaluate(
    () => performance.getEntriesByName('menu-tap').length > 0,
  );
  if (!hittable || !received)
    throw new Error(`Closing addon panel blocked the menu tap at ${delay}ms`);
  console.log(`Mobile menu hittable at ${delay}ms and received the tap`);
}

async function checkViewport(browser, url, width, height) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, hasTouch: width === 390 });
  await page.goto(url, { waitUntil: 'networkidle0' });
  await page.addScriptTag({ content: axe.source });
  await page.waitForSelector('[role="toolbar"] button', { visible: true });
  await inspect(page);
  if (width === 390) {
    await page.click('[aria-label="Open addon panel"]');
    await page.waitForSelector(controls, { visible: true });
    await inspect(page);
    await tapMenuWhileClosing(page);
  } else {
    await page.waitForSelector(controls, { visible: true });
    await page.keyboard.press('Tab');
    await inspect(page);
    await page.hover('[role="tab"][aria-selected="false"]');
    await page.focus(controls);
    await inspect(page);
    const grid = '[aria-label="Grid visibility"]';
    await page.click(grid);
    await page.waitForSelector(`${grid}[aria-checked="true"]`);
    await page.hover('[aria-label="Reload story"]');
    await inspect(page);
    await page.click(grid);
  }
  await checkSidebar(page);
  await page.close();
}

const server = await preview({
  configFile: false,
  build: { outDir: '.out' },
  logLevel: 'silent',
  preview: { host: '127.0.0.1', port: 0, strictPort: true },
});
let browser;
try {
  const { port } = server.httpServer.address();
  const url = `http://127.0.0.1:${port}/?path=/story/examples-mixed-renderers--twig-card`;
  browser = await launch({
    args: process.env.CI ? ['--disable-setuid-sandbox', '--no-sandbox'] : [],
  });
  recordBrowserEvidence('storybook-manager', await browser.version());
  await checkViewport(browser, url, 1280, 800);
  await checkViewport(browser, url, 390, 844);
  if (!rules.size) failures.add('manager-head.css contains no style rules');
  for (const selector of rules) {
    if (!matched.has(selector))
      failures.add(`Unmatched manager-head.css rule: ${selector}`);
  }
  if (failures.size) throw new Error([...failures].join('\n'));
  console.log(
    `✓ Storybook manager passed at 1280×800 and 390×844 (${rules.size} CSS rules, states, target sizes and axe).`,
  );
} finally {
  await browser?.close();
  await server.close();
}
