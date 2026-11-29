# Pre-use dependency verification

DOMPurify 3.5.0 was selected based on the upstream security release (https://github.com/cure53/DOMPurify/releases/tag/3.5.0). The lockfile integrity hash is NOT yet verified. Before approving this PR, confirm it against the npm registry with `npm view dompurify@3.5.0 dist.integrity` (or `npm ci` on a clean cache), and confirm the release is published from the upstream cure53 project. Third-party repositories are not valid evidence.

On an isolated Linux developer environment, with no unrelated secrets:
1. Review the lockfile registry URLs and lifecycle scripts (including native modules).
2. Run `npm ci --ignore-scripts`, then `npm audit --json` and `npm run audit:security`. Save the results; investigate applicable high/critical findings.
3. After reviewing install scripts, run `npm ci` and `npm run test:markdown-security` on a desktop or Xvfb. Do not run Electron with --no-sandbox.
4. Review applicable upstream sanitizer advisories and add targeted regression fixtures as needed. Record exact versions and residual risk in the PR.

The dependency audit and runtime checks are mandatory before use; this document is not evidence that they passed.
