/** @file Jest browser environment backed by Core's jsdom dependency. */

import JSDOMEnvironment from '@jest/environment-jsdom-abstract';
import * as jsdom from 'jsdom';

export default class CoreJSDOMEnvironment extends JSDOMEnvironment {
  constructor(config, context) {
    const { projectConfig } = config;
    const { userAgent, ...options } = projectConfig.testEnvironmentOptions;

    // Jest's abstract environment still uses ResourceLoader for this option.
    // jsdom 31 accepts the same setting as a resource option.
    super(
      typeof userAgent === 'string'
        ? {
            ...config,
            projectConfig: {
              ...projectConfig,
              testEnvironmentOptions: { resources: { userAgent }, ...options },
            },
          }
        : config,
      context,
      jsdom,
    );
  }
}
