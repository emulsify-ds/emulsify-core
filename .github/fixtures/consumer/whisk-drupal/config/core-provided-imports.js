/**
 * Exercises installed packages through the same imports a project uses.
 */
import { load } from 'js-yaml';
import colors from 'picocolors';
import { expect } from 'storybook/test';

expect(load('ready: true')).toEqual({ ready: true });
expect(typeof colors.green).toBe('function');
