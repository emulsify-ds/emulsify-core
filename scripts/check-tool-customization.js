#!/usr/bin/env node
/** @file Verify the extension guide's examples in the installed Storybook. */

import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import {
  checkConsumerStorybook,
  withConsumerBrowser,
} from './lib/consumer-storybook.js';

const storyId = 'examples-badge--default';

async function checkPage(browser, baseUrl, mode) {
  const asset = await fetch(`${baseUrl}/sample.txt`);
  assert.equal(asset.status, 200);
  assert.match(await asset.text(), /Shared asset/);

  const page = await browser.newPage();
  page.setDefaultTimeout(60_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(`${baseUrl}/?path=/story/${storyId}`);
    // The dependency optimizer can reload the preview on a cold dev start.
    // Query each document afresh when Puppeteer retries after navigation.
    await page.waitForFunction(
      () =>
        document.querySelector('head #emulsify-manager-theme') &&
        document.querySelector('head meta[name="project-manager"]') &&
        document.querySelector('head meta[name="manager-hook"]') &&
        document
          .querySelector('.sidebar-header')
          ?.textContent.includes('Design library'),
    );

    await page.goto(`${baseUrl}/iframe.html?id=${storyId}&viewMode=story`);
    await page.waitForFunction(() => {
      const badge = document.querySelector(
        '[data-density="comfortable"] #project-badge',
      );
      if (!badge) return false;
      const style = getComputedStyle(badge);
      return (
        document.querySelector('head meta[name="project-preview"]') &&
        document.querySelector('head meta[name="preview-hook"]') &&
        badge.textContent.trim() === 'Hello CORE!' &&
        style.display === 'flex' &&
        style.padding === '12px'
      );
    });
    assert.deepEqual(errors, []);
    console.log(
      `✓ ${mode}: project branding, heads, static files and styled Twig badge.`,
    );
  } catch (error) {
    throw new Error(
      `${mode}: ${error.message}\nPage errors: ${JSON.stringify(errors)}`,
      { cause: error },
    );
  } finally {
    await page.close();
  }
}

assert.ok(process.argv[2], 'Expected a packed consumer directory.');
await withConsumerBrowser('tool-customization', (browser) =>
  checkConsumerStorybook(resolve(process.argv[2]), (url, mode) =>
    checkPage(browser, url, mode),
  ),
);
