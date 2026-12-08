# Boundary workflows for OpenCode

Personal Herdr desktop sidebar module. `main-prs` places a compact list between
Spaces and Agents; it does not replace the existing Claude Skills panel.

- **Review PR** → `@boundary-pr-review`
- **Implement tests** → `@boundary-integration-implementation`

Click a row, confirm the repository/worktree path, enter a PR URL or task, and
choose **Start new tab**. Opening or canceling the form never submits a task.
The form captures its originating local space, so switching focus does not
retarget a launch. Enter in the multiline task field only adds a newline.

These global skills live under `~/.config/opencode/skills/`. They are also usable
directly in an OpenCode prompt by their `@` IDs. The implementation skill follows
the host-catalog session's focused, reference-based integration-test process;
neither skill grants permission to commit, push, publish a review or bypass
learning checkpoints.

## Execution and trust

This is new personal code, not an installed third-party updater. No network
requests, polling, file writes or agent submissions occur during initialization.
On Start, the module runs read-only `git rev-parse --show-toplevel` in the supplied
directory and verifies `~/.opencode/bin/opencode --version` is V2. It then invokes
Herdr's supported `tab.new` command with an explicit space, folder, executable
argv with the literal prompt passed as `--prompt`'s value. It omits Herdr's `task`
field, which otherwise supplies positional input that OpenCode V2 interprets as a
directory. It never uses `hc send`, paste, keys or another terminal.
The new coding agent has the user's normal OpenCode permissions and capabilities.

The absolute V2 path is intentional: this Mac's core/GUI login environment
resolves bare `opencode` to Homebrew V1 (1.18.31), while the personal executable
reports `opencode v2.3.0`. No global PATH, agent launcher, keys or settings changed.
Remote spaces are refused because these skills and the executable are local.
Checks and validation failures leave the form open. After a successful dispatch,
Herdr owns startup/failure reporting; dispatch does not prove a task completed.

## Verification

```sh
node --experimental-vm-modules --test ~/.config/herdr-app/mods/workflows/.tests/workflows.test.mjs
herdr-app check ~/.config/herdr-app/mods/workflows
herdr-app status
```

Mocked tests cover explicit `--prompt` arguments and absent Herdr `task` for both
workflows, invalid/remote input, duplicate
Start, missing prerequisites/V1 rejection, cancellation, hot reload and no checking
side effects. Both forms and the sidebar were inspected in native app screenshots.
No live coding task was submitted as part of those checks.

## Rollback

The pre-change personal layout is backed up at:
`~/.config/herdr-app/backups/workflows-20261204-120515/main-prs.json`.
Keys, settings and custom tab-bar source are also copied there as preservation
evidence. To remove the sidebar, remove only the `workflows` block from
`sidebar-lists` in `layouts/main-prs.json`; do not overwrite newer layout edits.
The `mods/workflows` directory and the two global skill folders can then be removed
independently. No services or agents need restarting.
