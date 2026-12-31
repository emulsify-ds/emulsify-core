describe('generated consumer test stack', () => {
  it('provides jsdom 31 through the configured environment', () => {
    expect(navigator.userAgent).toMatch(/\bjsdom\/31\./u);
    document.body.innerHTML = '<main data-consumer-fixture>Ready</main>';

    expect(document.querySelector('[data-consumer-fixture]')?.textContent).toBe(
      'Ready',
    );
  });

  it('installs a dependency tree without whatwg-encoding', () => {
    const { readFileSync } = process.getBuiltinModule('node:fs');
    const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'));
    const deprecatedPackages = Object.keys(packages).filter((name) =>
      /(?:^|\/)node_modules\/whatwg-encoding$/u.test(name),
    );

    expect(deprecatedPackages).toEqual([]);
  });
});
