export default {
  rootDir: '..',
  testEnvironment: '@emulsify/core/jest-environment-jsdom',
  testMatch: ['<rootDir>/{components,src}/**/*.{test,spec}.{js,mjs,cjs}'],
  collectCoverageFrom: [
    'components/**/*.{js,mjs,cjs}',
    'src/**/*.{js,mjs,cjs}',
  ],
  coverageDirectory: '.coverage',
  passWithNoTests: true,
};
