# Pinned foundation and local hardening

- Foundation: https://github.com/harshcurious/herdr-agent-revive
- Commit: `d4b991dc264ba6416871f014da895196bf279943`
- This is a locally hardened implementation, not a byte-for-byte upstream installation.
- Separate decision/host-wiring modules, strict session ID and POSIX quoting checks, canonical existing directories, recovered-shell identity checks, pre-send revalidation, CAS record claims, bounded failure handling, explicit dry-run/live mode, and a `checking()` guard were added.
- Codex uses the installed CLI's `codex resume <id>` syntax, not the unsupported `--no-daemon` flag.
- Claude/Codex hooks and an OpenCode V2 TUI plugin record exact session identity without prompts or transcripts. The OpenCode restore check queries the local service for the recorded root session and directory and rejects non-default service configuration.
- Permission-bypass flags and continuation prompts are not restored.
- See README.md for fail-closed restrictions. An isolated core-recovery test is not a real-agent or full-reboot test.
- Review fix: transitional loss/pending terminal states preserve the session record and reset readiness counting. Only explicit kill/server-stop or ordinary exit with an exit code tombstones a non-live terminal; regression tests cover pending loss followed by shell recovery.
- 2026-12-04 reboot fix: pin both OpenCode verification and launch to the V2 installation at `<home>/.opencode/bin/opencode`; verify its major version rather than trusting the GUI login PATH. Unit/host-wiring tests cover a conflicting Homebrew V1 installation.
- Already-active OpenCode session identity is checked across local terminals before resume and again before delivery. Obsolete duplicate recovery metadata is retired with its identity retained, without touching either terminal or the saved conversation.
