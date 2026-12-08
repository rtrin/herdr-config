# Personal Herdr workbench

- Both `workbench` and `main-prs` include Review PR / Implement tests through `mods/workflows` and the two Boundary OpenCode skills. Preserve the literal `--prompt` argv launch fix; opening a form must never submit work.
- Personal shortcut panels and the `agent-revive` / `herdr-side-question` TUI plugins are documented in the repository's `docs/personal-workflows.md`. Recovery state is machine-local; recovery remains opt-in and defaults to dry-run.

- Active personal layout: `layouts/workbench.json`, cloned from `main-prs`. Preserve the original layout, PR panel, session recovery and existing terminals.
- Between Spaces and Agents: `mods/workbench` provides editable prompt drafts, a new-tab template, current-repository worktrees, a global auto-approval switch and an Agentic tasks entry. Drafts only copy text; by default the separate `mods/agentic-tasks` panel runs work only after explicit contract approval.
- Prompts: `/goal` builder, risk-based implementation workflow, priority, readability and design-system guidance live in `mods/workbench/prompts.js`. Role/model choices live on OpenCode agents. The generated `/goal` retains its 4000-character cap.
- Template: OpenCode on the left; personal `workbench-changes` panel above a shell on the right. Use Herdr's `knownAgents()` discovery, not noninteractive shell PATH checks. Creating a template creates a fresh tab; it must not rearrange an existing working tab or submit a prompt.
- The dev-server/shell pane defaults to approximately 10% of the right-hand column height. Apply that once after the new tab is measured; preserve subsequent manual resizing.
- `mods/workbench-changes` is a private clone of shipped Changes. The file list and code preview use 20:75 shares of available content height. Keep syntax coloring and diff addition/deletion backgrounds. Coloring is a bounded lexical approximation, not a full language parser.
- Worktree actions reuse Herdr's built-in New/Open dialogs. No automatic deletion, force removal, merge, commit or push.
- Agentic tasks use `~/.config/opencode/agentic/runner.py`: local SQLite queue, approved frozen checks/budgets, isolated Git worktrees for writes, independent review and evidence. No terminal typing, silent retries, remote execution or automatic approvals. Non-Git folders support read-only reports only. Do not initialize Git automatically.
- High-risk tasks pause after reviewed plans for separate human approval. Paused/uncertain tasks never auto-resume. Scheduler is proposal-only and disabled by default. Keep managed Herdr integration files untouched.
- Do not edit shipped mods or layouts: Herdr rewrites them on startup. Change personal clones instead. Switch back with `herdr-app do layout.switch '{"name":"main-prs"}'`.

## Verification

`herdr-app check ~/.config/herdr-app/mods/workbench`

`herdr-app check ~/.config/herdr-app/mods/workbench-changes`

`node --experimental-vm-modules --test ~/.config/herdr-app/mods/workbench/prompts.test.mjs ~/.config/herdr-app/mods/workbench/ui.test.mjs ~/.config/herdr-app/mods/workbench-changes/syntax.test.mjs`

The Node UI tests use a synthetic host; also inspect the running app with `herdr-app shot` after UI changes. Never claim that a synthetic copy test alone verifies OS clipboard behavior.
