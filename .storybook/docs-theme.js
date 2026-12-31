/** @file Light theme for the optional Storybook Docs addon. */
import { create } from 'storybook/theming/create';

export const docsTheme = create({
  base: 'light',
  fontBase: '"Emulsify Mona Sans", system-ui, sans-serif',
  appBg: '#e6f5fc',
  appContentBg: '#ffffff',
  appPreviewBg: '#ffffff',
  appBorderColor: '#ccecfa',
  textColor: '#00202e',
  textMutedColor: '#00405b',
  colorPrimary: '#005f89',
  colorSecondary: '#005f89',
  barTextColor: '#00405b',
  barSelectedColor: '#005f89',
  inputBorder: '#7f878b',
  inputTextColor: '#00202e',
  buttonBorder: '#005f89',
});
