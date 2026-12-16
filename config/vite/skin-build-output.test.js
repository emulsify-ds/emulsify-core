/**
 * @file Build the Whisk consumer's skin slots through Core's Vite config.
 */

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repoRoot = process.cwd();
const fixture = join(repoRoot, '.github/fixtures/consumer/whisk-drupal/src');
const viteBin = join(repoRoot, 'node_modules/vite/bin/vite.js');
const viteConfig = join(repoRoot, 'config/vite/vite.config.js');

describe('skin slot build output', () => {
  let projectDir;

  beforeEach(() => {
    projectDir = mkdtempSync(join(tmpdir(), 'emulsify-skins-build-'));
    cpSync(fixture, join(projectDir, 'src'), { recursive: true });
  });

  afterEach(() => {
    rmSync(projectDir, { recursive: true, force: true });
  });

  it.each([
    ['classic', ['red', 'purple'], ['#00f']],
    ['night', ['#00f', 'purple'], ['red']],
    ['none', [], ['red', '#00f', 'purple']],
  ])('builds the component with the %s skin', (skin, included, excluded) => {
    const result = spawnSync(
      process.execPath,
      [viteBin, 'build', '--config', viteConfig, '--configLoader', 'native'],
      {
        cwd: projectDir,
        encoding: 'utf8',
        timeout: 20_000,
        env: {
          ...process.env,
          CI: '1',
          EMULSIFY_SKIN: skin,
          FORCE_COLOR: '0',
        },
      },
    );
    if (result.status !== 0) {
      throw new Error(
        [result.stdout, result.stderr, result.error].filter(Boolean).join('\n'),
      );
    }

    const css = readFileSync(
      join(projectDir, 'dist/components/skin-card/css/skin-card.css'),
      'utf8',
    );
    expect(css).toContain('display:grid');
    for (const color of included) expect(css).toContain('color:' + color);
    for (const color of excluded) expect(css).not.toContain('color:' + color);
    expect(existsSync(join(projectDir, 'dist/global/skins'))).toBe(false);
  });
});
