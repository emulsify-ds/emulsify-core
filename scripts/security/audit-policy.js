/**
 * @file Apply the same time-limited advisory decisions to both npm audits.
 */
const ghsa = /^GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/;
const fields = [
  'id',
  'package',
  'reason',
  'exposure',
  'upstream',
  'owner',
  'expires',
];

function validEntry(entry) {
  if (
    fields.some((key) => typeof entry?.[key] !== 'string' || !entry[key].trim())
  ) {
    return false;
  }
  const date = new Date(entry.expires);
  return (
    ghsa.test(entry.id) &&
    /^https?:\/\//.test(entry.upstream) &&
    URL.canParse(entry.upstream) &&
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === entry.expires
  );
}

function reviewReport(report, allowed, matched, errors) {
  const findings = report?.vulnerabilities;
  const counts = report?.metadata?.vulnerabilities;
  if (
    report?.auditReportVersion !== 2 ||
    !findings ||
    typeof findings !== 'object' ||
    Array.isArray(findings) ||
    counts?.total !== Object.keys(findings).length
  ) {
    errors.add('Invalid or incomplete npm audit report');
    return;
  }

  if (counts.high || counts.critical) {
    errors.add('The audit reports high or critical findings');
  }
  let sawAdvisory = false;
  for (const [name, finding] of Object.entries(findings)) {
    if (!['info', 'low', 'moderate'].includes(finding?.severity)) {
      errors.add(`Disallowed severity ${finding?.severity} for ${name}`);
    }
    if (!Array.isArray(finding?.via) || !finding.via.length) {
      errors.add(`Missing advisory details for ${name}`);
      continue;
    }

    // npm lists affected dependents as well as the underlying advisories.
    // A string points to a package whose own entry we check in this loop.
    for (const via of finding.via) {
      if (typeof via === 'string') {
        if (!Object.hasOwn(findings, via)) {
          errors.add(`Missing advisory details for ${via} via ${name}`);
        }
        continue;
      }
      sawAdvisory = true;
      if (via?.severity === 'info') continue;
      const id = typeof via?.url === 'string' && via.url.split('/').at(-1);
      if (!ghsa.test(id) || via.name !== name) {
        errors.add(
          `Unidentified advisory for ${name} (${via?.url ?? 'missing URL'})`,
        );
        continue;
      }
      const key = `${name} ${id}`;
      matched.add(key);
      if (!['low', 'moderate'].includes(via.severity)) {
        errors.add(`Disallowed severity ${via.severity} for ${key}`);
      } else if (!allowed.has(key)) {
        errors.add(`Unreviewed ${via.severity} advisory for ${key}`);
      }
    }
  }
  if (counts.total && !sawAdvisory) {
    errors.add('No underlying advisories for npm audit findings');
  }
}

export function evaluateAudits(reports, allowlist, today) {
  const errors = new Set();
  const allowed = new Set();
  const matched = new Set();
  if (!Array.isArray(allowlist) || !Array.isArray(reports) || !reports.length) {
    return {
      errors: ['Expected an allowlist and npm audit reports'],
      unused: [],
    };
  }
  for (const [index, entry] of allowlist.entries()) {
    if (!validEntry(entry)) {
      errors.add(`Invalid allowlist entry ${index + 1}`);
      continue;
    }
    const key = `${entry.package} ${entry.id}`;
    allowed.add(key);
    // ISO dates sort in calendar order. The expiry day itself is covered.
    if (entry.expires < today) {
      errors.add(`Expired allowlist entry for ${key} (${entry.expires})`);
    }
  }
  for (const report of reports) {
    reviewReport(report, allowed, matched, errors);
  }
  return {
    errors: [...errors],
    unused: [...allowed.difference(matched)],
  };
}
