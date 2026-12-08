/**
 * @file Tests for project-level Vite extension loading.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { spawnSync } from 'child_process';
import { pathToFileURL } from 'url';

import { loadProjectExtensions } from './project-extensions.js';

const makeTempProject = () => mkdtempSync(join(tmpdir(), 'emulsify-core-'));

const extensionDir = (projectDir) =>
  join(projectDir, 'config/emulsify-core/vite');

const writeExtension = (projectDir, fileName, source) => {
  const dir = extensionDir(projectDir);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, fileName), source);
};

const loadExtensions = (projectDir, env = {}) =>
  loadProjectExtensions({
    env: {
      projectDir,
      machineName: 'fixture-project',
      ...env,
    },
  });

const extensionFailure = (projectDir, fileName, operation, message) => ({
  message: expect.stringContaining(
    `Vite extension "${join(extensionDir(projectDir), fileName)}" failed ${operation}`,
  ),
  cause: expect.objectContaining({ message }),
});

const loadExtensionsWithNativeNode = (projectDir, env, resultExpression) => {
  const loaderUrl = pathToFileURL(
    join(process.cwd(), 'config/vite/project-extensions.js'),
  ).href;
  const projectEnv = {
    projectDir,
    ...env,
  };
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
import { loadProjectExtensions } from ${JSON.stringify(loaderUrl)};

const result = await loadProjectExtensions({ env: ${JSON.stringify(projectEnv)} });
console.log(JSON.stringify(${resultExpression}));
`,
    ],
    { encoding: 'utf8' },
  );

  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout);
  }

  return JSON.parse(result.stdout);
};

describe('loadProjectExtensions', () => {
  let projectDir;

  beforeEach(() => {
    projectDir = makeTempProject();
  });

  afterEach(() => {
    if (projectDir) {
      rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it('loads and uses config/emulsify-core/vite/plugins.js from the project root', async () => {
    writeExtension(
      projectDir,
      'plugins.js',
      `
module.exports = [
  {
    name: 'project-js-plugin',
    config() {
      return { define: { __PROJECT_JS_PLUGIN__: JSON.stringify(true) } };
    },
  },
];
`,
    );

    const { projectPlugins } = await loadExtensions(projectDir);

    expect(projectPlugins).toHaveLength(1);
    expect(projectPlugins[0].name).toBe('project-js-plugin');
    expect(projectPlugins[0].config()).toEqual({
      define: { __PROJECT_JS_PLUGIN__: 'true' },
    });
  });

  it('passes env to ESM default plugin factories', async () => {
    writeExtension(
      projectDir,
      'plugins.mjs',
      `
export default ({ env }) => [
  {
    name: \`project-factory-\${env.machineName}\`,
  },
];
`,
    );

    const projectPlugins = loadExtensionsWithNativeNode(
      projectDir,
      { machineName: 'env-aware' },
      'result.projectPlugins',
    );

    expect(projectPlugins).toEqual([{ name: 'project-factory-env-aware' }]);
  });

  it('supports ESM config/emulsify-core/vite/plugins.js in module projects', async () => {
    writeFileSync(
      join(projectDir, 'package.json'),
      JSON.stringify({ type: 'module' }),
    );
    writeExtension(
      projectDir,
      'plugins.js',
      `
export default [
  {
    name: 'project-esm-js-plugin',
  },
];
`,
    );

    const projectPlugins = loadExtensionsWithNativeNode(
      projectDir,
      { machineName: 'esm-js' },
      'result.projectPlugins',
    );

    expect(projectPlugins).toEqual([{ name: 'project-esm-js-plugin' }]);
  });

  it('supports CommonJS module exports', async () => {
    writeExtension(
      projectDir,
      'plugins.cjs',
      `
module.exports = [{ name: 'project-cjs-module-export' }];
`,
    );

    const { projectPlugins } = await loadExtensions(projectDir);

    expect(projectPlugins).toEqual([{ name: 'project-cjs-module-export' }]);
  });

  it('supports CommonJS default exports', async () => {
    writeExtension(
      projectDir,
      'plugins.cjs',
      `
exports.default = ({ env }) => [
  {
    name: \`project-cjs-default-\${env.machineName}\`,
  },
];
`,
    );

    const { projectPlugins } = await loadExtensions(projectDir, {
      machineName: 'default-export',
    });

    expect(projectPlugins).toEqual([
      { name: 'project-cjs-default-default-export' },
    ]);
  });

  it('loads named extendConfig exports', async () => {
    writeExtension(
      projectDir,
      'plugins.mjs',
      `
export const extendConfig = (config, { env }) => ({
  define: {
    __BASE__: JSON.stringify(config.base),
    __PROJECT_NAME__: JSON.stringify(env.machineName),
  },
});
`,
    );

    const result = loadExtensionsWithNativeNode(
      projectDir,
      { machineName: 'extended-project' },
      `{
        projectPlugins: result.projectPlugins,
        extended: await result.extendConfig({ base: '/storybook/' }, {
          env: { machineName: 'extended-project' },
        }),
      }`,
    );

    expect(result.projectPlugins).toEqual([]);
    expect(result.extended).toEqual({
      define: {
        __BASE__: '"/storybook/"',
        __PROJECT_NAME__: '"extended-project"',
      },
    });
  });

  it.each(['plugins.mts', 'plugins.ts'])(
    'natively strips types when loading %s',
    (fileName) => {
      const type = fileName.endsWith('.mts') ? 'commonjs' : 'module';
      writeFileSync(join(projectDir, 'package.json'), JSON.stringify({ type }));
      writeExtension(
        projectDir,
        fileName,
        `
type Context = { env: { machineName: string } };
export default ({ env }: Context) => [{ name: env.machineName }];
`,
      );

      expect(
        loadExtensionsWithNativeNode(
          projectDir,
          { machineName: 'typed-plugin' },
          'result.projectPlugins',
        ),
      ).toEqual([{ name: 'typed-plugin' }]);
    },
  );

  it('loads plugins.ts from a CommonJS project using Node module semantics', () => {
    writeFileSync(
      join(projectDir, 'package.json'),
      JSON.stringify({ type: 'commonjs' }),
    );
    writeExtension(
      projectDir,
      'plugins.ts',
      'const name: string = "typed-cjs-plugin"; module.exports = { name };',
    );

    expect(
      loadExtensionsWithNativeNode(projectDir, {}, 'result.projectPlugins'),
    ).toEqual([{ name: 'typed-cjs-plugin' }]);
  });

  it.each([
    ['plugins.mjs', 'plugins.js'],
    ['plugins.js', 'plugins.cjs'],
    ['plugins.cjs', 'plugins.mts'],
    ['plugins.cjs', 'plugins.ts'],
    ['plugins.mts', 'plugins.ts'],
  ])('prefers %s to %s', (preferred, fallback) => {
    const exportStatement = preferred.endsWith('.cjs')
      ? 'module.exports ='
      : 'export default';
    writeExtension(
      projectDir,
      preferred,
      `${exportStatement} [{ name: 'preferred' }];`,
    );
    writeExtension(
      projectDir,
      fallback,
      'throw new Error("unexpected fallback");',
    );

    expect(
      loadExtensionsWithNativeNode(projectDir, {}, 'result.projectPlugins'),
    ).toEqual([{ name: 'preferred' }]);
  });

  it('awaits an async factory while preserving nested and falsy plugin options', () => {
    writeExtension(
      projectDir,
      'plugins.mjs',
      `
export default async ({ env }) => {
  const name = await Promise.resolve(env.machineName);
  return [{ name }, [false, null, undefined, Promise.resolve({ name: 'promised' })]];
};
`,
    );

    const result = loadExtensionsWithNativeNode(
      projectDir,
      { machineName: 'async-factory' },
      `{
        first: result.projectPlugins[0],
        excluded: result.projectPlugins[1].slice(0, 3),
        isPromise: result.projectPlugins[1][3] instanceof Promise,
        last: await result.projectPlugins[1][3],
      }`,
    );

    expect(result).toEqual({
      first: { name: 'async-factory' },
      excluded: [false, null, null],
      isPromise: true,
      last: { name: 'promised' },
    });
  });

  it.each([
    '{ name: "single-plugin" }',
    'Promise.resolve({ name: "single-plugin" })',
  ])('accepts a single plugin option from %s', (defaultExport) => {
    writeExtension(
      projectDir,
      'plugins.mjs',
      `export default ${defaultExport};`,
    );

    expect(
      loadExtensionsWithNativeNode(projectDir, {}, 'result.projectPlugins'),
    ).toEqual([{ name: 'single-plugin' }]);
  });

  it('leaves named-only modules out of the plugin list', () => {
    writeExtension(
      projectDir,
      'plugins.mjs',
      'export const name = "metadata"; export const extendConfig = () => ({});',
    );
    expect(
      loadExtensionsWithNativeNode(projectDir, {}, 'result.projectPlugins'),
    ).toEqual([]);
  });

  it('awaits an async named patcher and preserves its arguments and this value', () => {
    writeExtension(
      projectDir,
      'plugins.mjs',
      `
export async function extendConfig(config, { env }) {
  await Promise.resolve();
  return { base: config.base, name: env.machineName, prefix: this.prefix };
}
`,
    );

    expect(
      loadExtensionsWithNativeNode(
        projectDir,
        {},
        `await result.extendConfig.call(
          { prefix: 'project' },
          { base: '/preview/' },
          { env: { machineName: 'async-patch' } },
        )`,
      ),
    ).toEqual({ base: '/preview/', name: 'async-patch', prefix: 'project' });
  });

  it('reports the file when a module fails during loading', async () => {
    writeExtension(
      projectDir,
      'plugins.cjs',
      'throw new Error("cannot load");',
    );

    await expect(loadExtensions(projectDir)).rejects.toMatchObject(
      extensionFailure(
        projectDir,
        'plugins.cjs',
        'loading its "default" and "extendConfig" exports',
        'cannot load',
      ),
    );
  });

  it.each(['', 'async '])(
    'reports the file and export when a default %sfactory fails',
    async (modifier) => {
      writeExtension(
        projectDir,
        'plugins.cjs',
        `module.exports = ${modifier}() => { throw new Error('factory failure'); };`,
      );

      const plugins = loadExtensions(projectDir).then(
        ({ projectPlugins }) => projectPlugins,
      );
      await expect(plugins).rejects.toMatchObject(
        extensionFailure(
          projectDir,
          'plugins.cjs',
          'calling the "default" export',
          'factory failure',
        ),
      );
    },
  );

  it('retains the nested plugin array and promise references for a config patch', () => {
    writeExtension(
      projectDir,
      'plugins.mjs',
      `
const pending = Promise.resolve({ name: 'pending-plugin' });
const nested = [pending];
export default [pending, nested];
export const extendConfig = ({ plugins }) => ({
  samePromise: plugins[0] === pending,
  sameArray: plugins[1] === nested,
});
`,
    );

    expect(
      loadExtensionsWithNativeNode(
        projectDir,
        {},
        'await result.extendConfig({ plugins: result.projectPlugins })',
      ),
    ).toEqual({ samePromise: true, sameArray: true });
  });

  it('preserves a plugin promise rejection while an async patcher waits', () => {
    writeExtension(
      projectDir,
      'plugins.mjs',
      `
export default [Promise.reject(new Error('early rejection'))];
export async function extendConfig() {
  await new Promise((resolve) => setImmediate(resolve));
  return {};
}
`,
    );

    const failure = loadExtensionsWithNativeNode(
      projectDir,
      {},
      `await (async () => {
        await result.extendConfig({}, {});
        try {
          await result.projectPlugins[0];
        } catch (error) {
          return { message: error.message, cause: error.cause?.message };
        }
      })()`,
    );

    expect(failure).toEqual({ message: 'early rejection' });
  });

  it.each(['', 'async '])(
    'reports the file and export when the %spatcher fails',
    async (modifier) => {
      writeExtension(
        projectDir,
        'plugins.cjs',
        `exports.extendConfig = ${modifier}() => { throw new Error('patch failure'); };`,
      );

      const { extendConfig } = await loadExtensions(projectDir);
      const patch = Promise.resolve().then(() => extendConfig({}, {}));
      await expect(patch).rejects.toMatchObject(
        extensionFailure(
          projectDir,
          'plugins.cjs',
          'calling the "extendConfig" export',
          'patch failure',
        ),
      );
    },
  );

  it('returns empty extensions when no public project extension file exists', async () => {
    const { projectPlugins, extendConfig } = await loadExtensions(projectDir);

    expect(projectPlugins).toEqual([]);
    expect(extendConfig).toBeUndefined();
  });
});
