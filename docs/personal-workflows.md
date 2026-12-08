# Personal workflows, plugins and shortcuts

These additions extend the upstream `workbench` and `main-prs` layouts. They
do not replace the workbench's Agentic tasks panel or global auto-approval
control. Auto-approval remains off by default.

## Boundary workflows

The sidebar's **Review PR** and **Implement tests** rows load
`boundary-pr-review` and `boundary-integration-implementation` respectively.
The skill files are included under `.config/opencode/skills/`.

Choose a local space, open a row, confirm the repository/worktree path and
enter the task. Only **Start new tab** submits it. The launcher checks Git and
`~/.opencode/bin/opencode` V2, then passes the task as literal `--prompt` argv.
It omits Herdr's `task` field, which OpenCode interprets as a positional directory.
No shell interpolation or input to an existing terminal is used. The active
agent's permissions and approval rules still apply; no commit, push, deployment
or published review is authorized by the workflow itself.

## Plugins

The existing `cli.json` plugin list is extended with two relative directories:

- **agent-revive** records exact root-session identity through the included
  Herdr recorder hook. The companion recovery mod is not mounted automatically.
  Without a separately enabled, machine-local `.state/config.json` it only
  performs dry-run recovery. No recorded IDs or live-mode settings are exported.
- **herdr-side-question** exposes a local owner-only Unix socket for the
  currently displayed session and selected passage. **Cmd+Shift+A** opens a
  new right-hand pane with an editable question draft; it never submits it or
  interrupts the source. Draft prefill relies on OpenCode's internal route-prompt
  support and must be revalidated after upgrades. Remote/standalone/custom-DB
  sources are unsupported.

See the companion modules' READMEs for limitations. Preserve unrelated local
CLI settings when adding these plugin paths; do not replace a personalized
`cli.json` wholesale. Plugin dependencies/tooling must already be installed.

## Shortcuts and required panels

| Shortcut | Action |
| --- | --- |
| Ctrl+Shift+O | Screen picker: inspect paths/URLs on the current screen |
| Cmd+Shift+M | Local process/resource monitor |
| Cmd+Shift+K | Markdown Kanban panel |
| Cmd+Shift+A | Side-question draft in a new OpenCode pane |
| Cmd+Shift+S | Split right with the Skills panel |
| Cmd+Alt+Left / Right | Move keyboard focus between panes |
| Alt+Enter | Copy mode through the personal tab bar |
| Cmd+Alt+1…9 | Focus agents through the personal tab bar |
| Alt+Tab | Return to the previous pane |

The last three apply to both personal layouts. Existing Cmd+Alt+[ / ] space
navigation remains available. Required panel source is included, with pinned
upstream attribution in each `SOURCE.md`; no self-updater or installer is run.

These are trusted local programs with the user's filesystem/process/network
authority. Screen picker opens selected paths/URLs; the monitor can terminate
selected processes without another confirmation; Kanban can write boards and
run Git/GitHub/agent actions; Skills can edit skill files and submit a selected
skill to an agent. Restoring these files is not permission to exercise those
actions, enable recovery, bypass approvals or run third-party installers.

## Verification

```sh
node --test tests/personal-config.test.mjs
node --experimental-vm-modules --test .config/herdr-app/mods/workflows/.tests/workflows.test.mjs
AR_MOD="$PWD/.config/herdr-app/mods/agent-revive" node --test .config/herdr-app/mods/agent-revive/.tests/*.test.mjs
TMPDIR="${TMPDIR:-/tmp}" sh .config/herdr-app/mods/agent-revive/.tests/hook.test.sh .config/herdr-app/mods/agent-revive
XDG_CONFIG_HOME="$PWD/.config" node --test .config/herdr-app/mods/side-question/*.test.mjs
```

Use an isolated, short scratch directory for socket/recorder tests. Module
checks use `herdr-app check .config/herdr-app/mods/<name>`; all added panels
guard initialization side effects during checking. Tests use synthetic hosts,
scratch sockets and fake recorders, not live terminals or coding tasks.
Inspect the running layout after installation; a module check alone is not a
live task-launch, recovery, clipboard or shortcut test.

Keep `.state/`, sockets, transcripts, credentials and screenshots out of the
repository. The name-only Spaces panel and other unrelated local customizations
are intentionally outside this contribution.
