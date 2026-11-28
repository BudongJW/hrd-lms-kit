# Security policy

## Reporting a vulnerability

Please report security issues privately through GitHub: **Security, Report a vulnerability** on this repository
(https://github.com/BudongJW/hrd-lms-kit/security/advisories/new). Do not open a public issue.

Include the affected version or commit, steps to reproduce, and the impact you observed.
You will get a reply within 7 days. Fixes are released as soon as they are ready, and reporters are credited unless they ask otherwise.

## Scope

- The code in this repository
- The demo at https://hrd-lms.site (synthetic data only; it is reset every day)

Out of scope: denial-of-service tests, social engineering, findings that need a compromised device, and reports from automated scanners without a working proof.

## Supported versions

Only the latest commit on `main` receives fixes. Institutions running their own deployment should update regularly (see `docs/03-install-and-operate.md`, Updating).

Security design notes: `docs/07-security.md`.
