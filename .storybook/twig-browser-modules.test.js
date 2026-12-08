import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Twig from 'twig';
import { makeTwigBrowserModulesPlugin } from './twig-browser-modules.js';

describe('Storybook Twig browser modules', () => {
  const plugin = makeTwigBrowserModulesPlugin();
  const twigImporter = '/consumer/node_modules/twig/src/twig.loader.fs.js';

  it.each(['fs', 'path', 'node:fs', 'node:path'])(
    'provides an empty module for Twig importing %s',
    (source) => {
      const id = plugin.resolveId(source, twigImporter);
      expect(id).toMatch(/^\0.*\.cjs$/);
      expect(plugin.load(id)).toBe('module.exports = {};');
    },
  );

  it.each([
    '/consumer/node_modules/@emulsify/core/node_modules/twig/src/twig.js',
    '/consumer/node_modules/.pnpm/twig@3.0.0/node_modules/twig/src/twig.js',
    'C:\\consumer\\node_modules\\twig\\src\\twig.js',
  ])('handles Twig installed at %s', (importer) => {
    expect(plugin.resolveId('path', importer)).not.toBeNull();
  });

  it.each([
    '/consumer/src/story.js',
    'twig/consumer.js',
    '/consumer/node_modules/another-package/index.js',
    '/consumer/node_modules/twig-extra/index.js',
    '/consumer/node_modules/twig/node_modules/another-package/index.js',
    undefined,
  ])('leaves imports from %s to the normal resolver', (importer) => {
    for (const source of ['fs', 'path', 'node:fs', 'node:path']) {
      expect(plugin.resolveId(source, importer)).toBeNull();
    }
  });

  it('leaves unrelated modules alone', () => {
    expect(plugin.resolveId('http', twigImporter)).toBeNull();
    expect(plugin.resolveId('./path', twigImporter)).toBeNull();
    expect(plugin.load('/consumer/src/other.cjs')).toBeNull();
  });

  it('preserves Twig filesystem loading in Node and Jest', () => {
    const fixtureDir = mkdtempSync(join(tmpdir(), 'twig-node-loader-'));
    try {
      const templatePath = join(fixtureDir, 'greeting.twig');
      writeFileSync(templatePath, 'Hello {{ name }}');
      const template = Twig.twig({ path: templatePath, async: false });
      expect(template.render({ name: 'Node' })).toBe('Hello Node');
    } finally {
      rmSync(fixtureDir, { recursive: true, force: true });
    }
  });
});
