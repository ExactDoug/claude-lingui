# Pre-use dependency verification

DOMPurify 3.5.0 was selected based on the upstream security release (https://github.com/cure53/DOMPurify/releases/tag/3.5.0).

## Verification status (2026-11-29)

- Integrity hash: verified against the first-party npm registry metadata. versions["3.5.0"].dist.integrity equals the lockfile value (sha512-LYC0ZkE8P1V42JsRYTwMdme/2ET8SpOc5AA2eOFjP/IadvRd2fwiT4TVz5vkfy0XUx12aS2UaRkTnfVPNOv9vw==), and the version and tarball URL match. The registry publisher is cure53 and the repository is cure53/DOMPurify. This is a metadata and source check, not an independent download-and-hash of the tarball or npm signature/attestation verification. Third-party repositories are not valid evidence.
- Clean-cache `npm ci --ignore-scripts` succeeded (292 packages) at the audited commits.
- Audit at 24e03afbcef244f1c96474f3f734483b1799ed36 (Node 22 / npm 10): 0 critical, 0 high, 7 moderate, 0 low. `npm run audit:security` (--audit-level=high) exits 0. Resolved versions: electron 44.11.6 (^44.9.1), brace-expansion 1.1.22 / 2.1.8 / 5.1.0, undici 6.29.1 / 7.30.2, dompurify 3.5.0. Full audit.json is retained in the GitHub Actions artifacts for the audit runs. Only documentation changed after 24e03af (branch head 72d9df0 and later), so this audit result still applies to package.json and package-lock.json.
- Install scripts: only electron-winstaller 5.4.0 and node-pty 1.1.0 have install-time scripts. They were read and no unexpected network or credential access was found. Native binaries and transitive build tools were not exhaustively audited.
- Window opening: `setWindowOpenHandler` in main/main.js is done in this PR. It opens only https: URLs with a hostname and no embedded credentials via shell.openExternal, handles invalid URLs and rejection, and always returns deny, so no Electron window is created. In-app navigation hardening for links without target is deferred to PR #10.

## Residual risk (accepted for now, tracked as follow-up)

7 moderate audit findings remain: fast-uri, minimatch, and the packaging packages that depend on it (@electron/universal, app-builder-lib, dmg-builder, electron-builder, electron-builder-squirrel-windows). All are dev-only (build/packaging). Do not use `npm audit fix --force`; it proposes a breaking electron-builder downgrade. Re-audit and remediate these in a follow-up when a compatible non-breaking fix is available.

## Still required before merge

The Electron smoke test (`npm run test:markdown-security`) and the rel hook have NOT been run. This is the remaining gate.

On an isolated Linux developer environment, with no unrelated secrets:
1. Review the lockfile registry URLs and lifecycle scripts (including native modules).
2. Run `npm ci --ignore-scripts`, then `npm audit --json > audit.json` and `npm run audit:security`. Keep the full audit.json output and attach it to the PR; the --audit-level exit code alone is not a record.
3. After reviewing install scripts, run `npm ci` and `npm run test:markdown-security` on a desktop or Xvfb. Do not run Electron with --no-sandbox.
4. Review applicable upstream sanitizer advisories and add targeted regression fixtures as needed. Record exact versions and residual risk in the PR.

The runtime checks are mandatory before use; this document is not evidence that they passed.

## Keeping the exact pin current

dompurify is pinned to an exact version (no caret), so patch releases do not arrive automatically. Enable Dependabot security updates (or review the DOMPurify releases page on a regular schedule) and re-run the steps above for each bump.
