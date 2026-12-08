# Supervised agentic coding

## Use it

In Herdr's existing workbench sidebar choose **Agentic tasks**. Enter a local
workspace, objective/acceptance criteria and small/normal/high lane. Use
**Read-only report** for investigations or folders without Git. Choose **UI /
screenshot required** for user-facing changes (common UI extensions are also
detected after implementation). The sidebar's **Auto-approve all actions**
switch is off by default; when enabled, queued tasks start immediately,
reviewed high-risk plans continue automatically, and pending tool permissions
are approved once. Controller deny rules and uncertain recovery remain
conservative. The Herdr shared setting is authoritative for live workers and
the OpenCode permission hook; the controller JSON setting is retained as a
local fallback. The hook applies to permission prompts from any OpenCode
session while the toggle is on.

**Review task contract** only queues a task. Read its frozen checks, scope and
budgets, then **Approve & run task**. High-risk tasks stop after independent
plan review and require another explicit plan approval. Session IDs and the
**Open session / handle approvals** action let you resolve real OpenCode tool
permissions. The controller never answers permission prompts itself.

For interactive work without durable tracking: `/implement-task`,
`/review-task`, `/verify-task`. Detailed procedure is in the installed
`agentic-workflow` skill; model settings live in `~/.config/opencode/agent/*.md`.

## What the controller enforces

- SQLite task/events store under `~/.local/share/opencode/agentic`, private
  directory permissions; durable IDs and cause-key deduplication.
- Explicit contract approval, two-worker concurrency cap, no duplicate worker
  claims. A separate API session per stage with explicitly resolved role/model.
- Frozen verification argv/timeout definitions, source revision, and profile
  hash. No shell interpolation of task text or paths.
- Write tasks require a clean Git source and get a new branch/worktree. No
  automatic initialization, dependency install, delivery or worktree removal.
- Small: implement/check/behavior; normal: investigate/implement/check/behavior/
  independent review; high additionally gets planning/review/human approval.
- At most two repair rounds; 45-minute active-execution budget (human plan
  and confirmed tool-permission approval waits excluded) and $10 observed model
  cost budget by default. Costs depend on provider reporting; in-flight calls
  can overshoot and zero/missing prices are not a hard spending guarantee.
- Check processes have timeouts and process-group termination on pause/cancel.
  Default environment strips common credential variables, but repository code
  still runs with your OS user authority and can read accessible files.
- Successful checks plus independently reported behavior evidence, valid review
  JSON when required, and unchanged final HEAD/index/type/mode/content hash are
  necessary for Ready. Non-Git read-only folders also get before/after filesystem
  snapshots (50,000-entry limit; failures block, never silently pass). UI requires
  new round-scoped PNG files bound to the verified source hash and route/viewport metadata.
  Evidence authenticity/semantic correctness still involves model judgment.
- The independent verifier receives controller-recorded command exit codes,
  output tails, baseline diff and source hash—not just implementer claims.
- A later diff change is labeled stale when the task is opened/refreshed. Herdr
  idle is never used as a completion signal.

## Stops and recovery

Pause is a conservative stop, not an automatic replay/resume function. Cancel
keeps files. Missing permissions show Blocked while the original worker waits
within its budget; approve them in the existing OpenCode session. A stage/API
failure or uncertain submission is never replayed: inspect its recorded IDs and
logs, preserve the worktree, and create a new task for a consciously chosen
follow-up. This first version intentionally favors safety over seamless crash
recovery. Inspect stale claims with `doctor`, then use `recover TASK_ID
--approved`. Recovery refuses live/uncertain PIDs, cancels the old task,
interrupts its recorded session and releases only a confirmed stopped claim.
Failed/uncertain interruption retains capacity, even after the worker exits.
If an admission/create reply was lost, idle is insufficient: reconcile the
recorded request/session first, then explicitly use `--reconciled` with recovery.
It never resubmits work. Do not edit the database to bypass claims.

High-risk plan approval uses local user authority, not authenticated owner
attestation. No isolation from malicious local programs is claimed. Run
untrusted projects or genuinely unattended jobs in a restricted container/VM
without production credentials. OpenCode command-pattern rules are defense in
depth, not an OS sandbox or exhaustive detection of every dangerous spelling.

## CLI

```sh
python3 ~/.config/opencode/agentic/runner.py doctor
python3 ~/.config/opencode/agentic/runner.py list
python3 ~/.config/opencode/agentic/runner.py show TASK_ID
python3 ~/.config/opencode/agentic/runner.py events TASK_ID
python3 ~/.config/opencode/agentic/runner.py start TASK_ID --approved
python3 ~/.config/opencode/agentic/runner.py approve-plan TASK_ID --approved
python3 ~/.config/opencode/agentic/runner.py pause TASK_ID
python3 ~/.config/opencode/agentic/runner.py cancel TASK_ID
python3 ~/.config/opencode/agentic/runner.py recover TASK_ID --approved
```

Create payload: `runner.py create --json '<JSON>' --key <stable-cause>`, with
`repo`, `title`, `task`, `lane`, `readonly` and `ui`. There is no automatic
approval flag on creation. For a new project, add an `AGENTS.md` and
`.opencode/agentic.json` with `profiles.small/normal/high` arrays of checks:

```json
{"name":"unit tests","argv":["npm","test"],"timeout_seconds":300}
```

Use the actual project's commands, not this example by assumption. Review
scripts before approving; they run as your user, outside model tool permissions.
Checks copied into a worktree may need explicit dependency setup before a
subsequent run. Worktrees never copy untracked secrets or node_modules.

## Scheduling and event intake

Unattended execution is OFF. `schedules.json` has a disabled Cozy health example.
The scheduler can only queue read-only proposals; it never starts an agent or
spends tokens. Enable a schedule explicitly, then run:

```sh
python3 ~/.config/opencode/agentic/scheduler.py tick
```

The `.plist.example` is a disabled macOS launchd installation template. Review
its paths and schedule before copying it into `~/Library/LaunchAgents` and
loading it yourself. It is NOT installed or loaded automatically.

Issue/CI adapters can call `scheduler.py propose --event-id <stable-ID> --repo
<path> --title <title> --task <diagnosis-request>`. Input is treated as untrusted
read-only task data and deduplicated. No remote webhook listener, automatic
GitHub issue polling, push/merge bot or always-on execution daemon was enabled.
Dependency update and draft PR workflows can use the normal queue, with separate
explicit dependency-setup and delivery approvals.

At initial setup OpenCode 2.2.6's automation endpoint returned 404; the service
upgraded to 2.4.6 during verification. This controller does not depend on that
endpoint: it uses session APIs through `opencode api` for service discovery and
authentication. Role discovery, commands and permission rules were rechecked
after the restart. It does not read service credentials or construct an
unauthenticated side connection. Herdr World is optional, not a dependency.

## Current validation limits

The live read-only smoke run passed. The isolated write smoke run implemented
the change in its own worktree and passed the real exact-content check, but its
initial independent behavior check blocked for missing controller evidence.
The verifier now receives that evidence and regression coverage passes; the
follow-up live run was interrupted by the service restart and explicitly
cancelled/reconciled without replay. A full live write-to-Ready run is therefore
NOT claimed. Independent reviews found issues that were fixed; the final narrow
recovery fix is regression-tested but has not had another independent review.
Treat this as a supervised local beta, not production unattended infrastructure.

## Verification / maintenance

```sh
python3 -m unittest discover -s ~/.config/opencode/agentic -p 'test_*.py' -v
node --experimental-vm-modules --test ~/.config/herdr-app/mods/agentic-tasks/ui.test.mjs ~/.config/herdr-app/mods/workbench/prompts.test.mjs ~/.config/herdr-app/mods/workbench/ui.test.mjs
herdr-app check ~/.config/herdr-app/mods/agentic-tasks
herdr-app check ~/.config/herdr-app/mods/workbench
```

Synthetic tests are labeled separately from real app/model tests. Backups from
this installation are under `~/.config/opencode/backups/agentic-20261206-162143`.
Managed Herdr integration files and original layouts were not changed.
