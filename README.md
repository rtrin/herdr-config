# herdr-config

Personal Herdr and OpenCode configuration backup, including supervised agentic coding workflows.

## Included
- `.config/herdr-app/` — settings, keybindings, layouts, themes, shipped assets, personal workbench, diff panel and Agentic tasks panel.
- `.config/herdr/` — CLI/server configuration and plugin registration.
- `.config/opencode/` — non-secret configuration, role agents, slash commands, skills, plugins, instructions, dependency manifests and the agentic task controller.
- `examples/cozy/` — project instruction, verification-profile and CI examples. These are not application source and are not automatically restored.

New snapshots exclude credentials, service tokens, task databases, worktrees, screenshots, logs, telemetry, backups, dependencies, plugin checkouts and current session/pane state. The initial commit already tracked some legacy state files; they are preserved unchanged rather than refreshed with current private sessions. Review those legacy files before sharing or restoring them.

This is a personal macOS backup, not a portable installer. Some executable, workspace and test paths point to `/Users/richardtrinh` or that machine's temporary directory; adjust them on another machine.

## Agentic coding

Both personal layouts also include **Review PR** / **Implement tests** workflows,
two OpenCode TUI plugins and additional keyboard shortcuts with their required
panels. See [personal workflows and shortcuts](docs/personal-workflows.md) for
setup, trust boundaries, opt-in recovery and verification. These additions do
not export live sessions or enable global auto-approval.

- Herdr → **Agentic tasks** previews a frozen task contract before approval.
- `/implement-task`, `/review-task` and `/verify-task` provide interactive workflows.
- Write jobs require a clean Git checkout and committed `.opencode/agentic.json`; they use isolated worktrees, checks, evidence and bounded review/repair.
- High-risk plans require a separate approval. Cancellation/recovery never silently replay uncertain submissions.
- Scheduling is proposal-only and disabled by default. No launchd job, unattended executor, automatic push or deployment is enabled by this backup.

See [controller documentation](.config/opencode/agentic/README.md) for operation, tests and validation limits. The full live write-to-Ready smoke test is not claimed; the final narrow recovery fix is regression-tested but was not independently re-reviewed.

The personal workbench also has an explicit global auto-approval switch. Its current runtime toggle state is not exported, and the published controller's `auto_approve` default is deliberately `false`, even if enabled on the source machine. This export does not change the source machine's live setting. Keep auto-approval off unless you intentionally want to approve those operations; it is separate from the task controller's supervised defaults. Tool permissions and prompts are not an OS sandbox.

## Restore on another machine
Review the files and back up your existing configuration first. Do not blindly restore legacy runtime state or overwrite unrelated local work.

```sh
git clone https://github.com/rtrin/herdr-config.git ~/herdr-config
rsync -av \
  --exclude=node_modules/ --exclude=backups/ --exclude=data/ \
  --exclude=shared.json --exclude=view.json --exclude=window.json \
  --exclude=installed.json --exclude=session.json --exclude=.state/ \
  --exclude=github-token --exclude=service.json \
  ~/herdr-config/.config/ ~/.config/
```

Install the required Herdr/OpenCode tooling and MCP dependencies separately. Restore credentials through the tools' sign-in flows or your own secret files/environment, never by committing them. The GitHub configuration references an untracked `~/.config/opencode/github-token` file; no token is included here. Install OpenCode plugin dependencies from `.config/opencode/package.json` after reviewing the lockfile.

Select the personal `workbench` layout in Herdr. Review project examples before copying them into a real checkout. Recheck model availability, machine-specific paths and permissions after restoring.

## Verification

```sh
python3 -m unittest discover -s .config/opencode/agentic -p 'test_*.py' -v
node --experimental-vm-modules --test .config/herdr-app/mods/agentic-tasks/ui.test.mjs .config/herdr-app/mods/workbench/prompts.test.mjs .config/herdr-app/mods/workbench/ui.test.mjs
herdr-app check .config/herdr-app/mods/agentic-tasks
herdr-app check .config/herdr-app/mods/workbench
```

Synthetic tests are not substitutes for real application and integration verification. Never publish fresh credentials, session exports or runtime evidence to this public repository.
