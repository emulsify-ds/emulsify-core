/**
 * @file Shared accessibility linting configuration.
 *
 * These defaults are consumed by the pa11y script and can be extended by
 * consuming projects through their local Emulsify config.
 */

export default {
  storybookBuildDir: '.out',
  discoverStories: true,
  pa11y: {
    actions: ['wait for element #storybook-root > * to be visible'],
    includeNotices: false,
    includeWarnings: false,
    runners: ['axe'],
  },
  // Ignore rules that are noisy for isolated component pages.
  ignore: {
    codes: ['landmark-one-main', 'page-has-heading-one'],
    descriptions: ['Ensures all page content is contained by landmarks'],
  },
  // Projects can add story IDs to those discovered in the Storybook index.
  components: [],
};
