# Security policy

## Supported versions

Use the [latest stable release](https://github.com/emulsify-ds/emulsify-core/releases/latest)
as the supported baseline for security fixes. Include the exact affected
version in a report, even if you cannot upgrade to reproduce the problem.

| Version        | Guidance                                                                                                                                       |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 5.x            | For a prerelease, include the commit SHA. After publication, use the latest stable patch.                                                      |
| 4.x            | Use the latest patch while 4.x is current. After 5.0 ships, check the [migration guide](docs/migration-5x.md) and report any upgrade blockers. |
| Older versions | Include the affected version and whether the issue also occurs on a current release.                                                           |

Maintainers decide whether to backport a fix for an older release. Core has
no guaranteed support period or response deadline. See the
[maintenance and backport decisions](docs/maintainer-decisions.md#maintenance-commitments-and-backports).

## Report a vulnerability privately

**Keep vulnerability details out of public issues, pull requests and discussions.**

1. Sign in to GitHub and open [Core's security advisories](https://github.com/emulsify-ds/emulsify-core/security/advisories).
2. Choose **Report a vulnerability** to open a private report.
3. Include the affected Core and Node.js versions, platform, impact and
   minimal steps to reproduce. Remove credentials and private project data.
4. Use the private advisory thread for follow-up and coordinate disclosure
   with the maintainers.

If the button is missing, a repository administrator must
[enable private vulnerability reporting](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/configure-vulnerability-reporting/configure-for-a-repository).
Until a private channel is available, ask the maintainers to enable reporting
without disclosing any details of the vulnerability.

## Dependency security reviews

- [Core 5.0.0 security review](docs/security-5.0.0.md)
- [Core 4.5.0 security review](docs/security-4.5.0.md)
