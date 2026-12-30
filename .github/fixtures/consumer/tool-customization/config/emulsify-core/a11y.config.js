export default {
  concurrency: 4,
  pa11y: {
    actions: ['wait for element #project-badge to be visible'],
    // Hosted Linux runners do not expose a usable Chromium sandbox.
    ...(process.env.CI && process.platform === 'linux'
      ? {
          chromeLaunchConfig: {
            args: ['--no-sandbox', '--disable-setuid-sandbox'],
          },
        }
      : {}),
  },
};
