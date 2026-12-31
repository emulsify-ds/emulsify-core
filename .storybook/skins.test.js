import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

function runVite(check) {
  const repo = process.cwd();
  const moduleUrl = (path) =>
    JSON.stringify(pathToFileURL(join(repo, path)).href);
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      `
        import assert from 'node:assert/strict';
        import fs from 'node:fs';
        import { tmpdir } from 'node:os';
        import { dirname, join } from 'node:path';
        import { pathToFileURL } from 'node:url';
        import { build, createServer } from ${moduleUrl('node_modules/vite/dist/node/index.js')};
        import { createViteFinal } from ${moduleUrl('.storybook/main-vite.js')};
        import { resolveEnvironment } from ${moduleUrl('config/vite/environment.js')};

        // Vite canonicalizes its root, including Windows short directory names.
        const root = fs.mkdtempSync(join(fs.realpathSync.native(tmpdir()), 'emulsify-storybook-skins-'));
        const write = (relative, value) => {
          const file = join(root, relative);
          fs.mkdirSync(dirname(file), { recursive: true });
          fs.writeFileSync(file, value);
          return file;
        };

        try {
          delete process.env.EMULSIFY_SKIN;
          process.chdir(root);
          fs.symlinkSync(${JSON.stringify(join(repo, 'node_modules'))}, join(root, 'node_modules'), 'junction');
          write('project.emulsify.json', JSON.stringify({
            system: { skin: 'classic' },
            variant: { structureImplementations: [{ name: 'components', directory: 'src/atoms' }] },
          }));
          const entry = write('preview.js', 'export { activeSkin, skins, loadSkinStyles } from "virtual:emulsify-skins";');
          write('src/atoms/_a.scss', '@forward "emulsify-skin:components/beta";');
          write('src/atoms/_b.scss', '// @forward "emulsify-skin:ignored";\\n@use "emulsify-skin:components/%61lpha";');
          write('src/components/_outside.scss', '@forward "emulsify-skin:ignored";');
          write('src/skins/classic/skin.json', JSON.stringify({ name: 'classic', label: 'Z Classic' }));
          write('src/skins/modern/skin.json', JSON.stringify({ name: 'modern', label: 'A Modern', extends: 'classic' }));
          write('src/skins/classic/components/_alpha.scss', '.classic-alpha { color: red; }');
          write('src/atoms/skins/classic/_beta.scss', '@use "./marker"; .shared-beta { color: marker.$color; }');
          const marker = write('src/atoms/skins/classic/_marker.scss', '$color: blue;');
          write('src/skins/classic/_ignored.scss', '.ignored { color: blue; }');
          write('src/skins/modern/components/_alpha.scss', '.modern-alpha { color: green; }');

          const env = resolveEnvironment();
          const config = await createViteFinal(env)(
            { mode: 'production', build: { outDir: 'storybook-static' } },
            { configType: 'PRODUCTION' },
          );
          ${check}
        } finally {
          process.chdir(${JSON.stringify(repo)});
          fs.rmSync(root, { recursive: true, force: true });
        }
      `,
    ],
    { encoding: 'utf8', timeout: 20_000 },
  );
  if (result.status !== 0) {
    throw new Error(
      [result.stdout, result.stderr, result.error].filter(Boolean).join('\n'),
    );
  }
}

it('compiles each skin into a separately imported JS stylesheet without emitting preview CSS', () => {
  runVite(`
    const { rollupOptions, ...buildConfig } = config.build;
    const bundle = await build({
      ...config,
      configFile: false,
      logLevel: 'silent',
      build: {
        ...buildConfig,
        write: false,
        lib: { entry, formats: ['es'] },
        rolldownOptions: {
          input: entry,
          output: { entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' },
        },
      },
    });

    const output = (Array.isArray(bundle) ? bundle[0] : bundle).output;
    const entryChunk = output.find(chunk => chunk.isEntry);
    assert.equal(entryChunk.dynamicImports.length, 2);
    assert.ok(!entryChunk.code.includes('.classic-alpha'));
    assert.ok(!entryChunk.code.includes('.modern-alpha'));
    assert.ok(!output.some(file => file.fileName.endsWith('.css')));
    for (const file of output) write('rendered/' + file.fileName, file.code ?? file.source);
    const preview = await import(pathToFileURL(join(root, 'rendered', entryChunk.fileName)));

    assert.equal(preview.activeSkin, 'classic');
    assert.deepEqual(preview.skins, [
      { name: 'modern', label: 'A Modern', extends: 'classic' },
      { name: 'classic', label: 'Z Classic' },
    ]);
    const [classic, modern] = await Promise.all([
      preview.loadSkinStyles('classic'),
      preview.loadSkinStyles('modern'),
    ]);
    assert.match(classic, /\\.classic-alpha.*\\.shared-beta/s);
    assert.match(modern, /\\.modern-alpha.*\\.shared-beta/s);
    assert.doesNotMatch(classic, /\\.modern-alpha|\\.ignored/);
    assert.doesNotMatch(modern, /\\.classic-alpha|\\.ignored/);
    assert.equal(await preview.loadSkinStyles('none'), '');
    await assert.rejects(preview.loadSkinStyles('absent'), /absent.*modern, classic/);
  `);
}, 25_000);

it('updates both stylesheets after a shared module edit and logs one restart notice for metadata and module-set changes', () => {
  runVite(`
    let completeEvent;
    const warnings = [];
    const hotMessages = [];
    const server = await createServer({
      ...config,
      configFile: false,
      logLevel: 'silent',
      optimizeDeps: { noDiscovery: true, include: [] },
      server: {
        middlewareMode: true,
        watch: null,
        ws: false,
        hotUpdateEnvironments: async (activeServer, hmr) => {
          await Promise.all(Object.values(activeServer.environments).map(hmr));
          completeEvent();
        },
      },
    });

    try {
      server.config.logger.warn = (message) => warnings.push(message);
      const client = server.environments.client;
      client.hot.send = (message) => hotMessages.push(message);
      await client.pluginContainer.buildStart({});
      await server.transformRequest('/preview.js');
      const virtual = await server.transformRequest('virtual:emulsify-skins');
      const stylesheetUrls = [...virtual.code.matchAll(/import\\("([^"]+)"\\)/g)].map((match) => match[1]);
      assert.equal(stylesheetUrls.length, 2);
      const checkColor = async (color) => {
        const styles = await Promise.all(stylesheetUrls.map((url) => server.transformRequest(url)));
        for (const { code } of styles) {
          assert.ok(code.includes('color: ' + color), code);
          assert.ok(!code.includes('__vite__updateStyle'), code);
        }
      };
      const dispatch = (event, path) => new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Vite HMR timed out')), 4000);
        completeEvent = () => { clearTimeout(timeout); resolve(); };
        server.watcher.emit(event, path);
      });

      await checkColor('blue');
      write('src/atoms/skins/classic/_marker.scss', '$color: orange;');
      await dispatch('change', marker);
      await checkColor('orange');
      assert.ok(hotMessages.some(({ type }) => type === 'full-reload'));
      assert.deepEqual(warnings, []);

      const md = write('src/skins/skins.json', JSON.stringify({ default: 'modern' }));
      await dispatch('add', md);
      const added = write('src/skins/modern/components/_beta.scss', '.modern-beta {}');
      await dispatch('add', added);
      await dispatch('change', join(root, 'project.emulsify.json'));
      assert.equal(warnings.length, 1);
      assert.match(warnings[0], /Restart Storybook to refresh the available skins/);
    } finally {
      await server.close();
    }
  `);
}, 25_000);
