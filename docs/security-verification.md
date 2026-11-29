# Pre-use dependency verification

DOMPurify 3.5.0 was selected based on the upstream security release (https://github.com/cure53/DOMPurify/releases/tag/3.5.0). The lockfile integrity hash is NOT yet verified. Before approving this PR, confirm it against the npm registry with `npm view dompurify@3.5.0 dist.integrity` (or `npm ci` on a clean cache), and confirm the release is published from the upstream cure53 project. Third-party repositories are not valid evidence.

On an isolated Linux developer environment, with no unrelated secrets:
1. Review the lockfile registry URLs and lifecycle scripts (including native modules).
2. Run `npm ci --ignore-scripts`, then `npm audit --json > audit.json` and `npm run audit:security`. Keep the full audit.json output and attach it to the PR; the --audit-level exit code alone is not a record.
3. After reviewing install scripts, run `npm ci` and `npm run test:markdown-security` on a desktop or Xvfb. Do not run Electron with --no-sandbox.
4. Review applicable upstream sanitizer advisories and add targeted regression fixtures as needed. Record exact versions and residual risk in the PR.
5. Confirm the main process blocks or routes window opening (`setWindowOpenHandler`) so links with target=_blank cannot open Electron windows. The sanitizer hook adds rel="noopener noreferrer", but this is a separate control.

The dependency audit and runtime checks are mandatory before use; this document is not evidence that they passed.

## Keeping the exact pin current

dompurify is pinned to an exact version (no caret), so patch releases do not arrive automatically. Enable Dependabot security updates (or review the DOMPurify releases page on a regular schedule) and re-run the steps above for each bump.
