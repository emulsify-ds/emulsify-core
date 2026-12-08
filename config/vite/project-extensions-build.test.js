/**
 * @file Build a project using native TypeScript and asynchronous Vite extensions.
 */

import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

it('builds a project with a TypeScript plugin factory and async config patch', () => {
  const projectDir = mkdtempSync(join(tmpdir(), 'emulsify-ts-vite-build-'));
  try {
    const extensionDir = join(projectDir, 'config/emulsify-core/vite');
    const componentDir = join(projectDir, 'src/components/card');
    mkdirSync(extensionDir, { recursive: true });
    mkdirSync(componentDir, { recursive: true });
    writeFileSync(join(projectDir, 'package.json'), '{"type":"module"}');
    writeFileSync(
      join(projectDir, 'project.emulsify.json'),
      '{"project":{"platform":"none"}}',
    );
    writeFileSync(
      join(componentDir, 'card.js'),
      'console.log(__PROJECT_EXTENSION__);',
    );
    writeFileSync(
      join(extensionDir, 'plugins.ts'),
      `
        import type { Plugin, PluginOption, UserConfig } from 'vite';

        const marker: string = 'TypeScript Vite extension loaded';
        const plugin: Plugin = {
          name: 'typescript-project-extension',
          generateBundle() {
            this.emitFile({
              type: 'asset',
              fileName: 'extension-marker.txt',
              source: marker,
            });
          },
        };

        export default async (): Promise<PluginOption[]> => {
          return [false, [Promise.resolve(plugin)]];
        };

        export const extendConfig = async (): Promise<UserConfig> => {
          const value = await Promise.resolve(marker);
          return { define: { __PROJECT_EXTENSION__: JSON.stringify(value) } };
        };
      `,
    );

    const result = spawnSync(
      process.execPath,
      [
        join(process.cwd(), 'node_modules/vite/bin/vite.js'),
        'build',
        '--config',
        join(process.cwd(), 'config/vite/vite.config.js'),
      ],
      { cwd: projectDir, encoding: 'utf8' },
    );
    if (result.status !== 0) {
      throw new Error(result.error?.message || result.stderr || result.stdout);
    }

    const bundle = readFileSync(
      join(projectDir, 'dist/components/card/js/card.js'),
      'utf8',
    );
    expect(bundle).toContain('TypeScript Vite extension loaded');
    expect(
      readFileSync(join(projectDir, 'dist/extension-marker.txt'), 'utf8'),
    ).toBe('TypeScript Vite extension loaded');
  } finally {
    rmSync(projectDir, { recursive: true, force: true });
  }
});
