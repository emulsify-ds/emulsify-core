import { createElement } from 'react';

export const parameters = {
  layout: 'centered',
  a11y: { config: { branding: 'design-system' } },
};

export const decorators = [
  (Story, { globals }) =>
    createElement('main', { 'data-density': globals.density }, Story()),
];

export const globalTypes = {
  density: {
    description: 'Vertical spacing',
    toolbar: { items: ['comfortable', 'compact'] },
  },
};

export const initialGlobals = { density: 'comfortable' };
