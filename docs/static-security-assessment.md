# Claude LinGUI — static security assessment

**Date:** 2026-11-29  
**Repository:** [ExactDoug/claude-lingui](https://github.com/ExactDoug/claude-lingui)  
**Purpose:** Determine whether this desktop Claude Code wrapper exhibits overt malicious behavior, separately from determining whether every security regression test passes.

## Executive conclusion

No evidence of intentional data exfiltration, credential harvesting, covert telemetry, a hidden command-and-control channel, keylogging, covert screenshot collection, cryptocurrency mining, silent automatic updates, undisclosed persistence, or deliberately obfuscated first-party code was identified in the reviewed application source.

The implementation is consistent with its advertised purpose: a local Electron UI that runs the installed Claude Code CLI, streams its output, stores chat history, presents permission requests, and offers desktop conveniences. This is a source-based assessment, not a proof of absence of malware or a runtime security certification. The security-hardening stack should be synchronized before use; do not mistake a clean static malicious-intent review for an executed Electron smoke test.

## Scope and reproducibility

- PR #8 snapshot: [a2054a5aa4a3533aad933274c6e2f899bcaa58f0](https://github.com/ExactDoug/claude-lingui/commit/a2054a5aa4a3533aad933274c6e2f899bcaa58f0).
- Top-of-stack snapshot (PR #14): [aa6ce689044cdd7e9e160519fecac9198a9655be](https://github.com/ExactDoug/claude-lingui/commit/aa6ce689044cdd7e9e160519fecac9198a9655be).
- Inspected the repository tree, first-party main/preload modules, renderer data flows and HTML/CSP, network and process call sites, persistence, authentication, screenshots, permission bridge, package configuration, packaging scripts, and release workflow. Compared relevant source variants in the intervening security PRs. Scanned the complete vendored xterm.js and addon-fit.js bundles for suspicious networking, dynamic execution, credential/storage and process-access patterns; not an exhaustive deobfuscation or independent upstream byte comparison.
- Prior npm registry verification and dependency audit evidence are included below. No additional Actions runs or application execution were performed for this static review.
- These were distinct, unsynchronized snapshots, not a test of a single fully integrated final release.

## Network and data-flow findings

| Path | Observed purpose and destination | Assessment |
| --- | --- | --- |
| Direct HTTPS request | User clicks Check for updates; GET to api.github.com/repos/ortius/claude-lingui/releases/latest, derived from package.json. User-Agent is claude-lingui. Parses latest release metadata and returns a link. | No chat, credential or inventory payload; no auto-download or automatic installation. GitHub can observe normal request metadata. |
| Local Claude Code child process | Spawns the installed claude CLI, normally using -p and stream-json. Prompts and explicit attachments are written to stdin; stdout/stderr feed the UI. Cloud session mode invokes the CLI with a cloud target. | Intended data flow to the CLI and its configured providers/services; no second hidden upload path identified. The CLI itself, its configuration, plugins, MCP servers, provider traffic and telemetry are outside the wrapper review. |
| Permission bridge | A per-session Unix-domain socket in a temporary directory connects the local approval MCP subprocess to Electron. | Local IPC, not an internet listener. Approval/denial responses go back to Claude Code. |
| Browser links | HTTPS sign-in, update and other external links can open in the user's browser. | User-directed navigation; HTTPS scheme restrictions are not a destination allowlist. A link may point to an arbitrary HTTPS host. |
| HTML preview (PR #8) | A separate BrowserWindow loads a data: HTML document containing tool-generated HTML. | Executable document can make arbitrary network requests; not evidence of an intentionally malicious destination. PR #13 removes this feature. |
| Main renderer | Local file-backed scripts and restrictive CSP; no direct fetch/XHR/WebSocket/beacon path found in first-party renderer code. | No hidden prompt-collection endpoint identified. CSP and IPC controls are defense in depth, not guarantees. |

Evidence: [update handler](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/main/main.js#L652-L693); [CLI session manager](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/main/claudeSession.js); [local permission bridge](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/main/permissionBridge.js); [approval MCP subprocess](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/main/permissionMcpServer.js); [main renderer CSP and scripts](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/renderer/index.html); [PR #8 executable preview](https://github.com/ExactDoug/claude-lingui/blob/a2054a5aa4a3533aad933274c6e2f899bcaa58f0/main/main.js#L591-L611); [external URL policy](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/main/windowSecurity.js).

## Sensitive data, privileged operations and persistence

| Area | Findings | Residual risk |
| --- | --- | --- |
| Authentication | AuthManager invokes claude auth login/status/logout. Pasted authorization codes are forwarded to the running CLI's stdin, and the renderer clears the input. No independent credential collection, token-file scanning or upload of authorization codes was identified. | The installed CLI and selected login URL must be trusted. The wrapper is not a credential isolation boundary. |
| Chat history | Settings and transcripts are saved as lingui-data.json in Electron's userData directory. Tool results and attachment content may be included. Past CLI sessions are enumerated from ~/.claude/projects for resume functionality. | Plaintext history can contain sensitive data; local access and backups matter. No encryption at rest or stronger filesystem-permission guarantee established. |
| Attachments/screenshots | File picker, drag/drop, clipboard image paste and explicit region capture produce pending attachments. They are passed to the CLI when sent. A development-only LINGUI_SCREENSHOT_PATH environment variable writes a startup image locally and quits. | Screen capture and attachments are sensitive by design. No periodic or covert capture/upload loop found. Global quick-capture explicitly submits a prompt. |
| Terminal and tool operations | Child processes invoke claude using argument arrays; node-pty supports interactive/attach/remote-control modes. Tools panel can change MCP configuration, enable/disable plugins, and stop/remove CLI agents. | Inherits the user's environment and filesystem privileges. CLAUDE_LINGUI_BIN or PATH can select the executable. Configured CLI tools/MCP servers and Remote Control have their own trust boundaries. |
| File access | Project listing, CLAUDE.md reads/writes, edit reversion, export, open/reveal paths. | Privileged renderer IPC can modify user-accessible files if abused; absolute-path checks do not enforce trusted project roots or resolve symlink issues. |
| Persistence | System tray keeps sessions alive after closing the main window; optional launch-at-login creates an XDG autostart desktop entry or uses Electron login-item settings. Global shortcuts register specific user-facing actions. | Conventional disclosed features, not a hidden startup implant or global keylogger. |
| Packaging/release | Local packaging scripts copy prebuilt application files, set the Chromium sandbox helper's setuid mode, create desktop entries/icons and assemble packages. Release workflow builds packages and publishes them to GitHub on version tags. | No unexpected data-upload or credential-access behavior identified in these first-party scripts. Trust of prebuilt native binaries, upstream release artifacts, build inputs and third-party Actions remains separate. |

Evidence: [authManager.js](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/main/authManager.js); [store.js](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/main/store.js); [cliTools.js](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/main/cliTools.js); [screenshotCapture.js](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/main/screenshotCapture.js); [renderer/app.js](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/renderer/app.js); [ptyManager.js](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/main/ptyManager.js); [file handlers](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/main/main.js#L474-L559); [autostart](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/main/main.js#L607-L644); [trayManager.js](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/main/trayManager.js); [Debian packaging](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/scripts/package-deb.sh); [Arch packaging](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/scripts/package-pacman.sh); [release workflow](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/.github/workflows/release.yml).

## Dependency integrity and audit evidence (PR #8)

1. DOMPurify is pinned to 3.5.0. The first-party [npm registry metadata](https://registry.npmjs.org/dompurify) matches the lockfile version, tarball URL and SHA-512 integrity value; npm identifies publisher cure53 and upstream cure53/DOMPurify. The [signed upstream release](https://github.com/cure53/DOMPurify/releases/tag/3.5.0) and npm gitHead reference distinct verified commits with the same Git tree (5a2f6cc8ce1097dd96f1dc1a85dae210cccbd13b). See [provenance evidence](https://github.com/ExactDoug/claude-lingui/pull/8#issuecomment-7257511155). No independent tarball hash computation or npm attestation/signature verification is claimed.
2. At baseline 9363550, all 292 locked dependency entries had registry URLs and integrity hashes. A clean-cache npm ci --ignore-scripts succeeded, and all 292 manifests were inventoried. The actual installed lifecycle scripts for node-pty 1.1.0 (prebuild selection, native build fallback, cleanup/copy) and electron-winstaller 5.4.0 (architecture-specific 7-Zip selection) were read; no unexpected networking or credential access was found in those inspected scripts. Native binaries, transitive build tools and every dependency's implementation were not audited exhaustively. [Baseline audit run](https://github.com/ExactDoug/claude-lingui/actions/runs/46274438082) | [evidence comment](https://github.com/ExactDoug/claude-lingui/pull/8#issuecomment-7257543571).
3. Baseline npm audit reported 3 high and 7 moderate findings. Remediation commit [24e03af](https://github.com/ExactDoug/claude-lingui/commit/24e03afbcef244f1c96474f3f734483b1799ed36) updates Electron 44.3.0 to 44.11.6 (constraint ^44.9.1), brace-expansion 1.1.18/2.1.4/5.0.9 to 1.1.22/2.1.8/5.1.0 and undici 6.28.1/7.29.1 to 6.29.1/7.30.2. Clean script-disabled install passed again. The exact candidate package and lockfile Git blob hashes matched the committed files; subsequent changes through the reviewed PR #8 head were documentation only.

| npm audit | Before | After |
| --- | ---: | ---: |
| Critical | 0 | 0 |
| High | 3 | 0 |
| Moderate | 7 | 7 |
| Low | 0 | 0 |
| npm run audit:security | Exit 1 | Exit 0 |

Full npm audit --json still exits 1 because moderate findings remain. These involve fast-uri, minimatch and five related Electron packaging packages. They are recorded as residual risk in [security-verification.md](security-verification.md); a dedicated follow-up issue and periodic re-audit remain recommended. Do not use npm audit fix --force (breaking Electron Builder downgrade proposed). DOMPurify was not flagged in this audit; that is not a guarantee of safety.

[Successful remediation audit](https://github.com/ExactDoug/claude-lingui/actions/runs/46274691733) | [retained candidate and audit artifact](https://github.com/ExactDoug/claude-lingui/actions/runs/46274691733/artifacts/15314898705) | [PR evidence comment](https://github.com/ExactDoug/claude-lingui/pull/8#issuecomment-7257579095). Artifacts have limited retention; the PR records the durable summary.

## Security hardening and stack status

These are ordinary security vulnerabilities and risks, not indicators of malicious intent. The seven existing PRs address the key concerns:

| PR | Scope | Snapshot head |
| --- | --- | --- |
| #8 | DOMPurify pin, dependency audit and HTTPS-only window opening | a2054a5 |
| #9 | Electron sandboxing and browser-side Markdown rendering | ca3c66e |
| #10 | Navigation and external URL restrictions | 8062d58 |
| #11 | Trusted IPC sender and payload validation | c45235d |
| #12 | Explicit permission modes, remove blanket approvals | 87fdff0 |
| #13 | Remove executable HTML preview | 96c0039 |
| #14 | Re-sanitize persisted history | aa6ce68 |

Important: PR #8 alone retains the original unsandboxed preload and executable HTML preview. The top-of-stack snapshot is not an integrated version of all recent fixes. Its package-lock.json still resolves Electron 44.3.0, not the audited 44.11.6, and the tree also lacks main/ipcLifecycle.js from PR #11/#12. Compare [PR #8 lockfile](https://github.com/ExactDoug/claude-lingui/blob/a2054a5aa4a3533aad933274c6e2f899bcaa58f0/package-lock.json) with [PR #14 lockfile](https://github.com/ExactDoug/claude-lingui/blob/aa6ce689044cdd7e9e160519fecac9198a9655be/package-lock.json) and [PR #11 lifecycle helper](https://github.com/ExactDoug/claude-lingui/blob/c45235db860719025231259099bcb5273e2b18d2/main/ipcLifecycle.js). At review time PR #9 reported a conflict. Synchronize bottom-to-top, verify that fixes are preserved (including sanitizer rel hook, bounded IPC and lifecycle fixes, legacy permission handling and audited lockfile), then inspect the resulting integrated source. Do not assume all fixes are present merely because the top branch has the highest PR number.

## Runtime-test limitation and disposition

The existing [Electron Markdown smoke test](https://github.com/ExactDoug/claude-lingui/blob/a2054a5aa4a3533aad933274c6e2f899bcaa58f0/tests/markdown-security.js) and [sanitizer/rel hook](https://github.com/ExactDoug/claude-lingui/blob/a2054a5aa4a3533aad933274c6e2f899bcaa58f0/main/preload.js#L1-L44) were inspected statically. The test checks ordinary Markdown/code rendering, malicious SVG/MathML/HTML, mutation-XSS fixtures, unsafe href stripping, and noopener/noreferrer on retained target attributes. It uses sandbox:false to match PR #8's current production preload. No actual Electron runtime pass or sandboxed-renderer coverage is claimed. Runtime compatibility and the exact behavior of the sanitizer in Electron remain unverified. The documented runtime merge/use gate in security-verification.md is not silently removed by this assessment; any decision to defer it is an explicit owner risk decision, not a test result.

For the narrow question of whether this wrapper contains overtly malicious first-party code, further GitHub Actions execution is not necessary to support the static conclusion. Recommend synchronizing and reviewing the security stack and building from the reviewed fork rather than trusting an upstream precompiled binary. Keep the draft state and existing merge controls until the owner decides the residual risk is acceptable. No application changes or additional workflow runs were requested as part of documenting this assessment.
