/** @jest-environment node */

import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

test('the exported BEM rule preserves selector diagnostics and ignores', () => {
  const warnings = JSON.parse(
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `
          import stylelint from 'stylelint';
          const { results } = await stylelint.lint({
            code: '/** @define button */\\n.button__icon { color: red; }\\n.legacy { color: blue; }\\n.wrong__icon { color: green; }',
            codeFilename: 'button.scss',
            config: {
              customSyntax: 'postcss-scss',
              plugins: ['@emulsify/core/stylelint/selector-bem-pattern'],
              rules: { 'plugin/selector-bem-pattern': { preset: 'bem', ignoreSelectors: ['^\\\\.legacy$'] } },
            },
          });
          console.log(JSON.stringify(results[0].warnings));
        `,
      ],
      { cwd: resolve(__dirname, '../..'), encoding: 'utf8' },
    ),
  );

  expect(warnings).toEqual([
    expect.objectContaining({
      line: 4,
      column: 1,
      endColumn: 13,
      rule: 'plugin/selector-bem-pattern',
      severity: 'error',
      text: 'Invalid component selector ".wrong__icon" (plugin/selector-bem-pattern)',
    }),
  ]);
});
