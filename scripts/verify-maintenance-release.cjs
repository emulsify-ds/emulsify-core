const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

// Check the maintenance history without invoking any publishing hooks.
async function main() {
  const cwd = path.resolve(__dirname, '..');
  const config = require('../release.config.cjs');
  const manifest = require('../package.json');
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  // Pick the highest stable version reachable from the checked-out branch.
  const baseline = git(
    'tag',
    '--merged',
    'HEAD',
    '--sort=-version:refname',
    '--list',
    'v3.*',
  )
    .split('\n')
    .find((tag) => /^v3\.\d+\.\d+$/.test(tag));
  assert.ok(baseline, 'No stable v3.x tag is reachable from HEAD');
  const maintenance = config.branches.find((branch) => branch.name === '3.x');
  assert.deepEqual(maintenance, {
    name: '3.x',
    range: '3.x',
    channel: 'legacy-3',
  });
  assert.ok(
    config.branches.includes('main'),
    'Keep the newer release branch configured',
  );
  assert.equal(manifest.publishConfig.tag, maintenance.channel);
  const npmPlugin = config.plugins.find(
    (plugin) => Array.isArray(plugin) && plugin[0] === '@semantic-release/npm',
  );
  assert.equal(npmPlugin[1].npmPublish, true);
  const [, analyzerOptions] = config.plugins.find(
    (plugin) =>
      Array.isArray(plugin) &&
      plugin[0] === '@semantic-release/commit-analyzer',
  );
  const { analyzeCommits } = await import('@semantic-release/commit-analyzer');
  const commits = git('log', '-z', '--format=%B', `${baseline}..HEAD`)
    .split('\0')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((message) => ({ message }));
  const type = await analyzeCommits(
    {
      ...analyzerOptions,
      parserOpts: {
        ...analyzerOptions.parserOpts,
        // The Angular preset recognizes breaking footers but misses feat!: titles.
        breakingHeaderPattern: /^([\w-]+)(?:\((.*)\))?!: (.+)$/,
      },
    },
    { cwd, commits, logger: { log() {} } },
  );
  assert.notEqual(type, 'major', 'A breaking change cannot ship on 3.x');
  const [major, minor, patch] = baseline.slice(1).split('.').map(Number);
  let version = baseline.slice(1);
  if (type === 'patch') version = `${major}.${minor}.${patch + 1}`;
  if (type === 'minor') version = `${major}.${minor + 1}.0`;
  assert.equal(
    manifest.version,
    version,
    `Expected package.json version ${version} after ${baseline}, found ${manifest.version}`,
  );
  console.log(
    JSON.stringify(
      {
        baseline,
        analyzedCommitCount: commits.length,
        type,
        version,
        branch: maintenance.name,
        channel: maintenance.channel,
        publishingInvoked: false,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
