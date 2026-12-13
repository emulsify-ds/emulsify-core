/**
 * @file Bridge postcss-bem-linter diagnostics into Stylelint 18.
 */

import { Result } from 'postcss';
import bemLinter from 'postcss-bem-linter';
import stylelint from 'stylelint';

const ruleName = 'plugin/selector-bem-pattern';

const isString = (value) => typeof value === 'string';
const isPattern = (value) => isString(value) || value instanceof RegExp;
const isSelector = (value) => isString(value) || typeof value === 'function';
const allowsLists = (check) => (value) =>
  Array.isArray(value) ? value.every(check) : check(value);

const implicitNames = allowsLists(isString);
const implicitOption = (value) =>
  typeof value === 'boolean' || implicitNames(value);

const options = {
  preset: ['suit', 'bem'],
  presetOptions: () => true,
  componentName: [isPattern],
  componentSelectors: [
    (value) =>
      isSelector(value) ||
      (isSelector(value?.initial) &&
        (!value.combined || isSelector(value.combined))),
  ],
  implicitComponents: [implicitOption],
  implicitUtilities: [implicitOption],
  utilitySelectors: [isPattern],
  ignoreSelectors: [allowsLists(isPattern)],
  ignoreCustomProperties: [allowsLists(isPattern)],
};

export default stylelint.createPlugin(
  ruleName,
  (settings) => (root, result) => {
    if (!settings) return;
    const valid = stylelint.utils.validateOptions(result, ruleName, {
      actual: settings,
      possible: options,
    });
    if (!valid) return;

    const lintResult = new Result();
    bemLinter(settings).Once(root, { result: lintResult });

    lintResult.warnings().forEach(({ node = root, text }) => {
      stylelint.utils.report({
        ruleName,
        result,
        node,
        index: 0,
        endIndex: node.selector?.length ?? 0,
        message: `${text} (${ruleName})`,
      });
    });
  },
);
