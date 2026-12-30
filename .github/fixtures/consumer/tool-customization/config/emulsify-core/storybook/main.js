import path from 'node:path';

export default {
  addons: [
    '@storybook/addon-docs',
    { name: '@storybook/addon-a11y', options: {} },
  ],
  viteFinal(config) {
    return {
      ...config,
      define: { ...config.define, __PROJECT_LABEL__: JSON.stringify('Core') },
    };
  },
  previewHead: (head) => head + '<meta name="preview-hook" content="badge">',
  managerHead: (head) => head + '<meta name="manager-hook" content="library">',
};

export function extendConfig(config, { env }) {
  return {
    ...config,
    staticDirs: [...config.staticDirs, path.resolve(env.projectDir, 'public')],
  };
}
