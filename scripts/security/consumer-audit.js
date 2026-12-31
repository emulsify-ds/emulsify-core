#!/usr/bin/env node
/**
 * @file Check what a fresh installation of the published files would resolve.
 */
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseNpmPackOutput, runNpm } from '../lib/proc.js';
import { sourceSnapshot } from '../lib/release-evidence.js';
import { evaluateAudits } from './audit-policy.js';

const root = resolve(import.meta.dirname, '../..');
const npm = (args, cwd = root) =>
  runNpm(args, {
    cwd,
    mode: 'exec',
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
const writeJson = (path, value) =>
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');

function installConsumer(directory) {
  const pack = parseNpmPackOutput(
    npm([
      'pack',
      '--ignore-scripts',
      '--json',
      '--pack-destination',
      directory,
    ]),
  );
  writeJson(join(directory, 'package.json'), {
    name: 'core-audit-consumer',
    version: '1.0.0',
    private: true,
    dependencies: { '@emulsify/core': `file:${pack.filename}` },
  });
  npm(
    [
      'install',
      '--ignore-scripts',
      '--prefer-online',
      '--no-audit',
      '--no-fund',
    ],
    directory,
  );
  return pack;
}

function audit(directory, file, flags = []) {
  let stdout;
  let exitCode = 0;
  try {
    stdout = npm(['audit', ...flags, '--json'], directory);
  } catch (error) {
    // npm exits 1 for findings as well as registry errors. Only a complete
    // report can be evaluated against the allowlist.
    if (error.status !== 1 || !error.stdout) throw error;
    stdout = error.stdout;
    exitCode = error.status;
  }
  const report = JSON.parse(stdout);
  if (report.error || !report.metadata?.vulnerabilities) {
    throw new Error(report.error?.summary || `No audit results for ${file}`);
  }
  const counts = report.metadata.vulnerabilities;
  console.log(`${file} (npm exit ${exitCode})`, counts);
  return { file, report, exitCode, counts };
}

function writeEvidence(directory, pack, audits, source, reviewedAt) {
  const evidence = join(root, 'docs/security', pack.version);
  mkdirSync(evidence, { recursive: true });
  const lock = join(evidence, 'consumer-package-lock.json');
  copyFileSync(join(directory, 'package-lock.json'), lock);
  copyFileSync(
    join(directory, 'package.json'),
    join(evidence, 'consumer-package.json'),
  );
  for (const { file, report } of audits) {
    writeJson(join(evidence, file), report);
  }

  // Keep the archived JSON in repository format and hash the exact bytes
  // reviewers can verify after checkout.
  npm([
    'exec',
    '--offline',
    '--no',
    '--',
    'prettier',
    '--write',
    lock,
    ...audits.map(({ file }) => join(evidence, file)),
  ]);
  writeJson(join(evidence, 'assessment.json'), {
    reviewedAt,
    sourceCommit: source.headSha,
    trackedClean: source.trackedClean,
    node: process.version,
    npm: npm(['--version']).trim(),
    platform: process.platform,
    arch: process.arch,
    pack: {
      version: pack.version,
      filename: pack.filename,
      integrity: pack.integrity,
    },
    consumerLockSha256: createHash('sha256')
      .update(readFileSync(lock))
      .digest('hex'),
    audits: audits.map(({ file, exitCode, counts }) => ({
      file,
      exitCode,
      counts,
    })),
  });
  // A failed install must never upload a previous review as fresh evidence.
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `evidence=${evidence}\n`);
  }
  console.log(`Evidence written to docs/security/${pack.version}/`);
}

const source = sourceSnapshot(root);
if (!source.headSha) throw new Error('Unable to determine the source commit.');
const allowlist = JSON.parse(
  readFileSync(join(root, '.github/security/audit-allowlist.json'), 'utf8'),
);
const directory = mkdtempSync(join(tmpdir(), 'emulsify-consumer-audit-'));
try {
  const pack = installConsumer(directory);
  const audits = [
    audit(directory, 'consumer-audit.json'),
    audit(directory, 'consumer-audit-omit-dev.json', ['--omit=dev']),
  ];
  const reviewedAt = new Date().toISOString();
  const { errors, unused } = evaluateAudits(
    audits.map(({ report }) => report),
    allowlist,
    reviewedAt.slice(0, 10),
  );
  writeEvidence(directory, pack, audits, source, reviewedAt);
  for (const entry of unused) console.log(`Unused allowlist entry: ${entry}`);
  for (const error of errors) console.error(error);
  if (errors.length) process.exitCode = 1;
  else console.log('Consumer audit passed.');
} finally {
  rmSync(directory, { recursive: true, force: true });
}
