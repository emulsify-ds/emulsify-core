/**
 * @file Verify Pa11y benchmark sample validation independently of browser timing.
 */

import { validateA11ySample } from './a11y.mjs';

const ids = ['button--default', 'card--default', 'link--default'];
const iframe = 'http://127.0.0.1:4321/iframe.html';
const reports = [
  `No issues found in component: ${iframe}?id=${ids[0]}`,
  `Execution failed for story: ${ids[1]}\nURL: ${iframe}?id=${ids[1]}`,
  `Issues found in component: ${iframe}?id=${ids[2]}`,
];

const sample = (startedIds, output = reports) => ({
  cap: 2,
  checks: startedIds.map((storyId) => ({ status: 'completed', storyId })),
  complete: true,
  output,
  outputCounts: {
    cleanReports: 1,
    failureReports: 1,
    findingReports: 1,
    summaryLines: 1,
  },
  peakActiveChecks: 2,
});

it('accepts reordered scan starts when Core reports in input order', () => {
  expect(
    validateA11ySample(sample([ids[1], ids[0], ids[2]]), ids),
  ).toMatchObject({
    complete: true,
    reportedAll: true,
    reportOrderMatches: true,
    storyIdsMatch: true,
  });
});

it('rejects duplicate checks and checks missing an expected ID', () => {
  expect(
    validateA11ySample(sample([ids[0], ids[0], ids[2]]), ids),
  ).toMatchObject({
    complete: false,
    storyIdsMatch: false,
  });
});

it('rejects out-of-order reports from the current Core runner', () => {
  const result = validateA11ySample(
    sample(ids, [reports[1], reports[0], reports[2]]),
    ids,
  );
  expect(result).toMatchObject({
    complete: false,
    reportOrderMatches: false,
    storyIdsMatch: true,
  });
});

it('still accepts reports from an older runner without a summary', () => {
  const olderSample = sample(ids, [reports[1], reports[0], reports[2]]);
  olderSample.cap = 'unbounded';
  olderSample.outputCounts.summaryLines = 0;
  expect(validateA11ySample(olderSample, ids)).toMatchObject({
    complete: true,
    reportedAll: true,
    reportOrderMatches: null,
  });
});
