# Permission verification

The GUI selects the explicit CLI default mode (not a promise that every tool will prompt). Claude Code's native allow/ask/deny rules and managed settings remain authoritative. See https://code.claude.com/docs/en/settings and https://code.claude.com/docs/en/permissions. Cloud sessions and the embedded interactive terminal have separate native permission behavior. The GUI no longer offers bypass mode or tool-name blanket approvals.

Before regular use: verify the installed CLI accepts --permission-mode default; inspect its init event and effective settings; exercise two different harmless commands requesting approval in one chat, another chat, duplicate responses, timeout and session stop. Test with temporary conflicting defaultMode and native allow/deny rules; never test against production or secrets. Confirm the UI describes native rule behavior accurately, and that unsupported modes fail without retrying a permissive launch. No live CLI verification has been performed in this draft.

## Init-mode check limitation

The session stops only when the CLI init event reports a permissionMode that differs from the requested one. If the init event does not include permissionMode, the mode is not verified: a one-time stderr notice is emitted and the explicit --permission-mode flag is the only control. This check fails open and should not be read as proof that the mode was verified.
