/**
 * @file Tests for the package-derived Node.js runtime policy.
 */

import { readFileSync } from 'node:fs';
import {
  assertNodeVersionSupported,
  compareNodeVersions,
  formatNodeVersionFailure,
  isNodeVersionSupported,
  parseMinimumNodeEngine,
  parseNodeVersion,
  SUPPORTED_NODE_ENGINE,
} from './check-node-version.js';

const readJson = (relativePath) =>
  JSON.parse(readFileSync(new URL(relativePath, import.meta.url), 'utf8'));

describe('Node.js runtime policy', () => {
  it('derives the supported engine from package.json', () => {
    const rootPackage = readJson('../package.json');
    expect(SUPPORTED_NODE_ENGINE).toBe(rootPackage.engines.node);
  });

  it('meets the release toolchain floor', () => {
    const { minimumVersion } = parseMinimumNodeEngine(SUPPORTED_NODE_ENGINE);
    const releasePackage = readJson(
      '../node_modules/semantic-release/package.json',
    );
    const dependencyMinimum = parseMinimumNodeEngine(
      releasePackage.engines.node,
    ).minimumVersion;

    expect(compareNodeVersions(minimumVersion, dependencyMinimum)).not.toBe(-1);
  });

  it.each(['24.24.0', '25.9.0', '26.12.1'])(
    'rejects Node.js %s below the supported minimum',
    (version) => {
      expect(isNodeVersionSupported(version)).toBe(false);
      expect(() => assertNodeVersionSupported(version)).toThrow(
        formatNodeVersionFailure(version),
      );
    },
  );

  it.each(['26.13.0', '26.13.1', '26.14.0', '27.0.0'])(
    'accepts the exact minimum and later patch, minor, or major version: %s',
    (version) => {
      expect(isNodeVersionSupported(version)).toBe(true);
      expect(() => assertNodeVersionSupported(version)).not.toThrow();
    },
  );

  it('compares semantic version parts numerically', () => {
    expect(compareNodeVersions('26.12.99', '26.13.0')).toBe(-1);
    expect(compareNodeVersions('26.13.0', '26.13.0')).toBe(0);
    expect(compareNodeVersions('27.0.0', '26.13.0')).toBe(1);
    expect(parseNodeVersion('26.13.0')).toEqual([26, 13, 0]);
  });

  it('parses only a single inclusive minimum engine expression', () => {
    expect(parseMinimumNodeEngine('>=20')).toEqual({
      minimumVersion: '20.0.0',
      parts: [20, 0, 0],
    });
    expect(parseMinimumNodeEngine('>=20.1')).toEqual({
      minimumVersion: '20.1.0',
      parts: [20, 1, 0],
    });
    expect(parseMinimumNodeEngine('>=20.1.2')).toEqual({
      minimumVersion: '20.1.2',
      parts: [20, 1, 2],
    });
  });

  it.each([
    '',
    '24.13.0',
    '^24.13.0',
    '>=24.x',
    '>=24.13.0 <25',
    '>=24.13.0 || >=25',
  ])('rejects malformed or unsupported engine expression: %s', (engine) => {
    expect(() => parseMinimumNodeEngine(engine)).toThrow(
      /Unsupported package\.json engines\.node expression/,
    );
  });

  it('reports both the required and current versions', () => {
    const message = formatNodeVersionFailure('26.12.1');

    expect(message).toContain('requires Node.js 26.13.0 or later');
    expect(message).toContain('package.json engines.node: ">=26.13.0"');
    expect(message).toContain('Current version: 26.12.1');
  });
});
