/** @file Verify the public browser environment used by Core's Jest config. */

it('runs Core tests in jsdom 31', () => {
  expect(navigator.userAgent).toMatch(/\bjsdom\/31\./u);
});
