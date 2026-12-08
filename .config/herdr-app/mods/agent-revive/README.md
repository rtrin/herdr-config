# agent-revive (hardened, local)

Based on harshcurious/herdr-agent-revive@d4b991dc264ba6416871f014da895196bf279943.
When herdr-core replaces a lost agent with a fresh shell in a kept terminal
(after a reboot or core crash), this mod types that agent's exact resume command
into the shell. It is not active until all of these are true: it is in a layout,
the agent hooks are installed, and `.state/config.json` is `{"mode":"live"}`.
Without that config it only does a dry run and shows toasts.

| Agent    | Recorder                                                    | Resume command (all quoted)            |
|----------|-------------------------------------------------------------|----------------------------------------|
| claude   | `hook.sh claude` on SessionStart + UserPromptSubmit         | `cd -- '<cwd>' && 'claude' '--resume' '<uuid>'` |
| codex    | `hook.sh codex` on SessionStart + UserPromptSubmit          | `cd -- '<cwd>' && 'codex' 'resume' '<uuid>'`    |
| opencode | TUI plugin `opencode-plugin/tui.js` → `hook.sh opencode`    | `cd -- '<cwd>' && '<home>/.opencode/bin/opencode' '-s' '<ses_…>'` |

Records: `.state/records/<terminal>.json` (hidden, so writing it does not reload the mod).

## Fail-closed rules
- Recorded only if the agent is the foreground job, started directly from the
  terminal's own interactive `zsh/bash/sh/dash/ksh` (`-l/-i` only). It may run
  through `headroom wrap`. Nested agents, nested shells, scripts, `claude -p`,
  `codex exec/review/...`, Claude's background daemon, `opencode --standalone/--server`,
  `run/serve/mini`, `OPENCODE_DB`, non-canonical or missing cwd, and malformed IDs are all skipped.
- OpenCode checks and launch both use `<home>/.opencode/bin/opencode`, not GUI
  PATH. Its version must identify V2; a missing/other installation fails closed.
  This avoids macOS GUI login PATH selecting a separate Homebrew V1 binary.
- A resume needs all of these: a local, Herdr-owned (`herdr.space`/`herdr.tab`), kept, top-level
  terminal; its own interactive shell in the foreground for 2 scans with status
  idle or null; and no child processes. The recorded shell (pid plus start time) must be gone or
  the boot time must have changed. The cwd must exist. Claude and Codex need the transcript at the
  default store path, with `CODEX_HOME` set to the default. OpenCode needs `opencode service get`
  to be `{}`. It also needs `GET /api/session/<id>` on the local service to return that root
  session with the same directory. The mod reads again right before sending, then makes a CAS
  claim, then sends.
- A failed send keeps the record (`active`, then `failed` after 3 attempts).
  The mod never deletes a record whose terminal still exists. It writes a tombstone instead.
- An exact session already reported by another live OpenCode terminal is not
  reopened. The obsolete recovery record is closed with its original identity
  and `superseded_by` retained; neither terminal nor the conversation is closed.
  Peer identity is checked again before delivery; unavailable identity fails closed.
  Idle V2 windows without OSC session IDs can use their recorder metadata only
  when it matches the live shell's PID, start time, boot and current folder.
- Unsupported: fish/nu/pwsh, remote machines, Windows, agy, Claude bg sessions, non-default
  CODEX_HOME, OpenCode non-default service config. Resumes don't go through headroom.

## Verification

Unit tests are preserved in `.tests/`. They use fake hooks/host APIs and scratch files, not the person's live terminals. Run them with an explicit scratch TMPDIR:

```sh
MOD="$HOME/.config/herdr-app/mods/agent-revive"
export AR_MOD="$MOD"
node --test "$MOD/.tests/logic.test.mjs" "$MOD/.tests/deps.test.mjs" "$MOD/.tests/plugin.test.mjs"
sh "$MOD/.tests/hook.test.sh" "$MOD"
herdr-app check "$MOD"
```

During installation, 21 decision tests, 5 plugin tests and 33 recorder assertions passed. The decision tests include pending loss followed by shell recovery, so a transitional finished state does not discard the session. A separate disposable core-recovery test suite passed 6 tests before that review fix, including delivery of a harmless quoted printf; no real coding agent was resumed and no real reboot was tested.

### 2026-12-04 reboot recovery repair

The first observed real reboot revealed that the GUI login PATH selected
Homebrew OpenCode V1 instead of the installed V2. The pinned executable and
duplicate-session checks were verified with 36 JavaScript tests, 33 recorder
assertions and a native mod check. Read-only preflight verified exact saved
sessions before enabling recovery. Four real OpenCode conversations were then
restored in their existing terminals and verified against fresh process-bound
recorder identities, all idle. The current conversation was moved by pane swap,
not restarted; its obsolete duplicate claim was retired without deleting its ID.
No prompts were submitted to the restored conversations. No additional reboot
or crash was induced for testing.

Backup: `~/.config/herdr-app/backups/agent-revive-v2-path-20261204-113108/`.
Unrelated keys, settings, personal layout, tabs-prs and side-question mod files
were fingerprinted and verified unchanged.

`hc send` can wait for an unfinished user draft. Although the mod revalidates the foreground shell immediately before claiming/sending, this is not an atomic core-level compare-and-send by process identity. Do not treat it as a transaction with human keyboard input. The resume command starts the agent on its conversation; it does not send an additional continuation prompt.
