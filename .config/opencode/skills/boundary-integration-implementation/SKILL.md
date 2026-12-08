---
name: Boundary Integration Implementation
description: Implement explicitly requested Boundary MCP server integration tests using existing resource patterns, real Boundary calls, persisted SDK readback, request capture, and focused verification while preserving approval boundaries.
---

# Boundary integration-test implementation

## Authorization and scope

- Use for explicitly requested Boundary MCP server integration-test implementation.
  Loading this skill, requesting a plan, or discussing review nits does not
  authorize edits. If direct implementation is authorized, honor that exact scope
  without adding unnecessary approval gates; preserve active learning checkpoints.
- Read current `AGENTS.md` and applicable nested instructions first; they override
  this workflow. Inspect branch/status and preserve all existing user changes.
- Keep changes in the requested resource test file unless broader work is approved.
  Use the requested new branch when authorized. Never commit, push, publish review
  comments, or create a PR without explicit authorization.
- A request to implement item 1 authorizes only item 1, not item 2 or other nits.

## Read before designing

1. Inspect the resource's handlers, typed parameters/results, SDK behavior, existing
   tests, and `internal/test` environment, cleanup, and request-capture helpers.
2. Read the closest examples from both Richard Trinh and Damian Debkowski:
   - Richard: `internal/integration/storage_buckets_test.go` (PR #73) for local
     helpers, direct calls, request capture, full/partial updates, and list tables;
     `sessions_test.go` (PR #62) for lifecycle/token behavior where applicable.
   - Damian: `groups_test.go` (PR #65), `users_test.go` (PR #64), `roles_test.go`
     (PR #63), or `scopes_test.go` (PR #55), whichever fits the actual resource.
   Paths above are under `internal/integration/`. If unavailable, read the PR or a
   relevant local alternative. References guide style, not mandatory coverage.
3. Derive a small coverage plan from supported operations/options and the user's
   scope. Identify reference patterns used and explain meaningful departures.
   `hostcatalogs_test.go` is an additional example, not a universal template.

## Implementation style

- Follow nearby filenames, `Test<Operation><Resource>` names, subtests, imports,
  and layout. Keep setup, handler call, and assertions visible and easy to follow.
- Use existing Boundary environments and `NewCallToolRequest` conventions. Direct
  handler calls, typed generic helpers, and callback-based mutation tables are all
  established options: choose the nearest fit, not a new test framework.
- Keep resource-specific setup/readback/comparison helpers local; mark helpers
  with `t.Helper()`. Reuse `internal/test`; add helpers only for meaningful reuse.
- Use typed parameter tables with explicit expectations for related cases. Use
  `require` for prerequisites, errors/types/nil safety and `assert` for outcomes.
- Compare tool responses with independent persisted SDK readback, plus explicit
  input-derived expectations; readback alone can miss two equally wrong values.
- Compare unordered actions/members with `ElementsMatch`, including collection
  action maps where present. Normalize only copies for remaining comparisons;
  never mutate real results or shared backing maps/slices to make assertions pass.
- Use existing per-test scopes and cascade cleanup. Respect scope ownership,
  lifecycle constraints, enterprise prerequisites, and established parallelism.
- Keep comments short and explain non-obvious intent. Avoid unrelated refactors.

## Coverage menu: apply only supported cases

- **Create:** full and minimal valid parameters; assert supplied fields and
  persisted resource. Cover relevant subtypes only within authorized scope.
- **Read:** existing resource and not-found behavior, including result/error shape.
- **Update:** full and partial typed cases; assert changed fields and preservation
  of omitted fields. Read the current version rather than guessing it. Capture
  real request bodies when needed to verify forwarding and omission semantics.
- **Delete:** verify persisted absence and supported not-found behavior.
- **Collection mutations:** explicit initial/input/expected cases using the nearest
  existing table pattern; verify persisted members and applicable empty semantics.
- **List:** table-test all applicable exposed options. Assert returned identities
  and forwarded query values with the shared capturing client that delegates to
  real Boundary. Seed enough resources and require multiple requests to prove
  pagination; do not replace integration behavior with canned responses.
- **Token refresh:** where exposed, carry the returned token through a real change
  and assert created and removed IDs according to the actual SDK/API contract.
- Never force this menu onto unsupported operations or invent API guarantees.

## Verification and handoff

1. Inspect current Makefile/CI instructions and environment requirements. Use the
   existing live test environment; never silently target production or leak license
   values. Explain missing Docker/license prerequisites and skips honestly.
2. Format touched Go files with repository-supported `gofmt` and `gofumpt` commands.
3. Run focused live tests, preferably with `-race -count=3 -shuffle=on`, selecting
   only the intended resource tests and required repository flags/build tags.
4. Run compile-only `go test ./... -run '^$'`, vet, applicable schema tests, and
   `make lint` as supported. Inspect targets before running; avoid unrelated edits.
5. Report exact commands/results and distinguish evidenced baseline failures from
   regressions. Do not expand scope to repair unrelated failures.
6. If independent review is requested or authorized by applicable instructions,
   request a read-only Sol review; do not delegate merely because this skill loaded.
   Review feedback is not blanket authority for additional code changes.
7. Summarize changed paths, coverage, examples used, deviations, and remaining
   limitations. Draft a PR description only when asked, matching the repository's
   template and relevant accepted PR style (for example storage buckets PR #73).
