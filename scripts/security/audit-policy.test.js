/**
 * @file Test advisory decisions offline using a reduced npm audit v2 report.
 */

import { readFileSync } from 'node:fs';
import { evaluateAudits } from './audit-policy.js';

function audit() {
  return JSON.parse(
    readFileSync(new URL('./npm-audit.fixture.json', import.meta.url), 'utf8'),
  );
}

const clean = {
  auditReportVersion: 2,
  vulnerabilities: {},
  metadata: {
    vulnerabilities: {
      info: 0,
      low: 0,
      moderate: 0,
      high: 0,
      critical: 0,
      total: 0,
    },
  },
};
const today = '2027-03-31';
const glob = {
  package: 'glob',
  id: 'GHSA-3g3m-2fjr-6pw4',
  reason: 'Waiting for a Jest update',
  exposure: 'Local tests',
  upstream: 'https://github.com/jestjs/jest/releases',
  owner: 'Core maintainers',
  expires: today,
};
const minimatch = { ...glob, package: 'minimatch', id: 'GHSA-g3hv-75wg-m249' };
const allowlist = [glob, minimatch];

describe('packed consumer audit policy', () => {
  it('accepts reviewed advisories through the expiry date, including their dependents', () => {
    expect(evaluateAudits([audit(), clean], allowlist, today)).toEqual({
      errors: [],
      unused: [],
    });
  });

  it('reports an entry absent from both audits without failing', () => {
    expect(evaluateAudits([clean, clean], [glob], today)).toEqual({
      errors: [],
      unused: ['glob GHSA-3g3m-2fjr-6pw4'],
    });
  });

  it('rejects an expired entry even after its advisory disappears', () => {
    const { errors } = evaluateAudits([clean], [glob], '2027-04-01');
    expect(errors).toEqual([
      expect.stringMatching(/expired.*GHSA-3g3m.*2027-03-31/i),
    ]);
  });

  it.each(['low', 'moderate'])(
    'requires a review for each %s advisory in either report',
    (severity) => {
      const report = audit();
      report.vulnerabilities.glob.via.push({
        name: 'glob',
        url: 'https://github.com/advisories/GHSA-c6wh-w8c3-cv3g',
        severity,
      });
      const { errors } = evaluateAudits([audit(), report], allowlist, today);
      expect(errors).toEqual([
        expect.stringContaining('glob GHSA-c6wh-w8c3-cv3g'),
      ]);
    },
  );

  it('matches both package and GHSA, deduplicating repeated findings', () => {
    const { errors, unused } = evaluateAudits(
      [audit(), audit()],
      [{ ...glob, package: 'other' }, minimatch],
      today,
    );
    expect(errors).toEqual([
      expect.stringContaining('glob GHSA-3g3m-2fjr-6pw4'),
    ]);
    expect(unused).toEqual(['other GHSA-3g3m-2fjr-6pw4']);
  });

  it.each(['high', 'critical'])(
    'rejects a %s finding even when allowlisted',
    (severity) => {
      const report = audit();
      report.vulnerabilities.glob.via[0].severity = severity;
      const { errors } = evaluateAudits([report], allowlist, today);
      expect(errors).toEqual([expect.stringContaining(severity)]);
    },
  );

  it('rejects high severity on a transitive dependency alone', () => {
    const report = audit();
    report.vulnerabilities['jest-config'].severity = 'high';
    const { errors } = evaluateAudits([report], allowlist, today);
    expect(errors).toContainEqual(expect.stringContaining('jest-config'));
  });

  it('checks the severity totals as well as individual findings', () => {
    const report = audit();
    report.metadata.vulnerabilities.critical = 1;
    const { errors } = evaluateAudits([report], allowlist, today);
    expect(errors).toContainEqual(expect.stringContaining('critical'));
  });

  it.each([
    { expires: '2027-02-30' },
    { expires: '2027-4-1' },
    { owner: ' ' },
    { reason: '' },
    { exposure: null },
    { upstream: 'untracked' },
    { id: 'GHSA' },
    { package: '' },
  ])('rejects invalid allowlist fields %j', (overrides) => {
    const { errors } = evaluateAudits(
      [clean],
      [{ ...glob, ...overrides }],
      today,
    );
    expect(errors).toEqual([expect.stringMatching(/invalid/i)]);
  });

  it.each(['https://example.org/unidentified', 123, undefined])(
    'rejects an unidentified advisory URL %j',
    (url) => {
      const report = audit();
      report.vulnerabilities.glob.via[0].url = url;
      const { errors } = evaluateAudits([report], allowlist, today);
      expect(errors).toEqual([expect.stringContaining('glob')]);
    },
  );

  it('fails closed on a missing transitive advisory', () => {
    const report = audit();
    report.vulnerabilities.glob.via = ['missing'];
    const { errors } = evaluateAudits([report], allowlist, today);
    expect(errors).toEqual([expect.stringContaining('missing')]);
  });

  it('rejects findings without any advisory details', () => {
    const report = audit();
    report.vulnerabilities.glob.via = [];
    expect(evaluateAudits([report], allowlist, today).errors).toContainEqual(
      expect.stringContaining('glob'),
    );
  });

  it('rejects a report containing only circular package references', () => {
    const report = audit();
    report.vulnerabilities.glob.via = ['minimatch'];
    report.vulnerabilities.minimatch.via = ['glob'];
    expect(
      evaluateAudits([report], allowlist, today).errors.length,
    ).toBeGreaterThan(0);
  });

  it.each([
    ['registry error', [{ error: 'registry unavailable' }]],
    ['missing findings', [{ ...clean, metadata: audit().metadata }]],
    ['no reports', []],
  ])('rejects incomplete results (%s)', (_reason, reports) => {
    expect(evaluateAudits(reports, [], today).errors.length).toBeGreaterThan(0);
  });
});
