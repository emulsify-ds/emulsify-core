/** @file Project preview annotations exercised by the mixed Storybook fixture. */

import React from 'react';

export const decorators = [
  (Story, { globals }) =>
    React.createElement(
      'div',
      { 'data-fixture-preview-density': globals.fixtureDensity },
      React.createElement(Story),
    ),
];

export const globalTypes = {
  fixtureDensity: {
    description: 'Preview density for the fixture',
    toolbar: {
      title: 'Fixture density',
      items: [
        { value: 'comfortable', title: 'Comfortable' },
        { value: 'compact', title: 'Compact' },
      ],
    },
  },
};

export const initialGlobals = { fixtureDensity: 'compact' };
