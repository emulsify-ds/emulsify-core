/** @file Public manager branding and package defaults. */
import { execFileSync } from 'node:child_process';

describe('Emulsify Storybook theme', () => {
  it('applies only branding overrides and distinguishes a full project theme', () => {
    const output = execFileSync(process.execPath, [
      '--input-type=module',
      '--eval',
      `
      import { createEmulsifyTheme } from '@emulsify/core/storybook';
      import defaults, { isEmulsifyTheme } from './.storybook/emulsifyTheme.js';
      import { create } from 'storybook/theming/create';
      const branded = createEmulsifyTheme({
        brandTitle: 'A project',
        brandImage: './logo.svg',
        brandUrl: './',
        brandTarget: '_self',
        appBg: 'hotpink',
      });
      console.log(JSON.stringify({
        defaults, branded, another: createEmulsifyTheme({ brandTitle: 'Another project' }),
        managed: [defaults, branded, create({ base: 'light' })].map(isEmulsifyTheme),
      }));
    `,
    ]);
    const { defaults, branded, another, managed } = JSON.parse(output);
    expect(defaults).toMatchObject({
      brandTitle: 'Emulsify',
      base: 'dark',
      appBg: '#00405b',
      barSelectedColor: '#ffa705',
    });
    expect(branded).toEqual({
      ...defaults,
      brandTitle: 'A project',
      brandImage: './logo.svg',
      brandUrl: './',
      brandTarget: '_self',
    });
    expect(another).toEqual({ ...defaults, brandTitle: 'Another project' });
    expect(managed).toEqual([true, true, false]);
  });
});
