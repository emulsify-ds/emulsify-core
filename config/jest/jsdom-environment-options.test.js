/**
 * @file Verify compatibility with the standard Jest browser options.
 * @jest-environment-options {"userAgent":"Emulsify test browser","url":"https://example.test/"}
 */

it('keeps the configured user agent and page URL', () => {
  expect(navigator.userAgent).toBe('Emulsify test browser');
  expect(location.href).toBe('https://example.test/');
});
