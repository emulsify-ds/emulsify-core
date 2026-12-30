it('provides the project DOM environment', () => {
  const badge = document.createElement('span');
  badge.textContent = 'Hello';
  expect(badge.textContent).toBe('Hello');
});
