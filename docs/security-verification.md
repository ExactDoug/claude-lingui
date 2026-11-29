# Pre-use dependency verification

DOMPurify 3.5.0 was selected based on the upstream security release (https://github.com/cure53/DOMPurify/releases/tag/3.5.0). The tarball digest was cross-checked against https://github.com/jmfederico/pi-web/blob/main/package-lock.json; verify it independently with `npm view dompurify@3.5.0 dist.integrity` before approving this PR.

On an isolated Linux developer environment, with no unrelated secrets:
1. Review the lockfile registry URLs and lifecycle scripts (including native modules).
2. Run `npm ci --ignore-scripts`, then `npm audit --json` and `npm run audit:security`. Save the results; investigate applicable high/critical findings.
3. After reviewing install scripts, run `npm ci` and `npm run test:markdown-security` on a desktop or Xvfb. Do not run Electron with --no-sandbox.
4. Review applicable upstream sanitizer advisories and add targeted regression fixtures as needed. Record exact versions and residual risk in the PR.

The dependency audit and runtime checks are mandatory before use; this document is not evidence that they passed.
