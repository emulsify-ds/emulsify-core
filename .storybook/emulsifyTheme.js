/**
 * @file Emulsify manager defaults and optional project branding.
 */
import { create } from 'storybook/theming/create';

const managerThemes = new WeakSet();

/** Build a complete Storybook theme from project branding and the shared palette. */
export function createEmulsifyTheme({
  brandTitle = 'Emulsify',
  brandUrl = 'https://emulsify.info',
  brandImage,
  brandTarget = '_blank',
} = {}) {
  const theme = create({
    base: 'dark',
    fontBase: '"Emulsify Mona Sans", system-ui, sans-serif',
    fontCode: 'ui-monospace, SFMono-Regular, Consolas, monospace',
    appBg: '#00405b',
    appContentBg: '#00202e',
    appHoverBg: '#005f89',
    appBorderColor: '#005f89',
    appPreviewBg: '#ffffff',
    appBorderRadius: 4,
    textColor: '#ffffff',
    textMutedColor: '#ccecfa',
    textInverseColor: '#00202e',
    colorPrimary: '#ffa705',
    // Storybook uses this behind white action labels. Manager CSS separates link ink.
    colorSecondary: '#005f89',
    barBg: '#00202e',
    barTextColor: '#ccecfa',
    barHoverColor: '#ffffff',
    barSelectedColor: '#ffa705',
    inputBg: '#00202e',
    inputBorder: '#66c5ef',
    inputTextColor: '#ffffff',
    inputBorderRadius: 4,
    buttonBg: '#00405b',
    buttonBorder: '#66c5ef',
    booleanBg: '#00202e',
    booleanSelectedBg: '#0077aa',
    brandTitle,
    brandUrl,
    brandImage,
    brandTarget,
  });
  managerThemes.add(theme);
  return theme;
}

/** A project supplying its own full theme owns its manager colors and sizing. */
export const isEmulsifyTheme = (theme) => managerThemes.has(theme);

// Importing a story renderer should not initialize the manager in the preview.
export default /* @__PURE__ */ createEmulsifyTheme();
