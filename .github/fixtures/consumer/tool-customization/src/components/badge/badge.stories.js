/* global __PROJECT_LABEL__ */
import { renderTwig } from '@emulsify/core/storybook';
import template from './badge.twig';

export default {
  title: 'Examples/Badge',
  render: renderTwig(template),
  args: { label: __PROJECT_LABEL__ },
};

export const Default = {};
