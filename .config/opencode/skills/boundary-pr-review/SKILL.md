---
name: Boundary PR Review
description: Review Boundary MCP server pull requests for correctness, maintainability, and integration-test quality using Richard Trinh and ddebko reference patterns; draft precise comments without posting or changing code unless approved.
---

# Boundary PR review

## Scope and approval

- Use for a requested Boundary MCP server PR or diff review. Loading this skill
  alone does not authorize starting a review, editing code, or publishing anything.
- Read the current repository's `AGENTS.md` and applicable nested instructions
  first. They take precedence over this workflow; preserve learning and approval
  checkpoints rather than treating this skill as permission to bypass them.
- Review read-only by default. A request to review, preview a nit, or draft a
  comment is not authorization to implement it. Honor explicitly numbered scope.
- Never submit comments, a review, an approval, or a request for changes without
  the user's approval. Do not commit or push unless explicitly requested.

## Establish evidence

1. Confirm the PR, base/head revisions, requested focus, and working-tree state.
   Preserve user work. Prefer an isolated checkout/worktree for another PR's code;
   never reset or overwrite an existing checkout to obtain a clean review.
2. Read the actual diff, surrounding code, handlers, parameter/result types, SDK
   contracts, and relevant shared test infrastructure before making claims.
3. Read the closest accepted examples from both Richard Trinh and Damian
   Debkowski (`ddebko`), using current branch code when available:
   - Richard: `internal/integration/storage_buckets_test.go` (PR #73),
     `sessions_test.go` (PR #62), and `internal/test/session.go`.
   - Damian: `internal/integration/groups_test.go` (PR #65), `users_test.go`
     (PR #64), `roles_test.go` (PR #63), and `scopes_test.go` (PR #55).
   If absent, consult the PR or another relevant local example. These are style
   references, not infallible implementations or compulsory coverage checklists.
4. Identify which examples apply and explain meaningful departures. Prefer the
   closest resource pattern over uniformity or a new abstraction framework.

## Review lenses

- **Correctness:** handler/SDK contract, scope and subtype rules, version handling,
  optional-field semantics, error/result behavior, and persisted-resource checks.
- **Integration fidelity:** real Boundary calls, independent SDK setup/readback,
  request capture that delegates to the real client, pagination/token behavior,
  and assertions that would fail for the suspected regression.
- **Isolation:** correct parent scopes, cleanup/cascade behavior, parallelism,
  shared client safety, and no dependency on test order or mutable global state.
- **Maintainability:** focused changes, readable setup/call/assert flow, local
  helpers only for actual repetition, typed tables, and short useful comments.
- **Assertions:** `require` for prerequisites/types, `assert` for outcomes;
  unordered collections use `ElementsMatch`. Comparison normalization must not
  mutate actual results or shared maps/slices and hide defects.
- **Repository hygiene:** appropriate copyright/SPDX headers, formatting, and
  unrelated changes. Do not turn personal style preferences into blockers.
- Derive coverage from the resource's actual supported contract. Do not demand
  unsupported CRUD operations, list options, token refresh, or enterprise cases.

## Verification

- Inspect repository test/lint commands and runtime prerequisites first, including
  Docker, enterprise license requirements, and existing skip behavior. Never print
  secrets or claim a skipped live test passed.
- Run focused tests when feasible. For changed integration tests, consider live
  `-race -count=3 -shuffle=on` runs with the correct resource selector and flags.
- Use compile-only checks across `./...`, vet, schema tests, formatting checks,
  and `make lint` as relevant to the requested review and available environment.
  Inspect Makefile targets first; avoid autofix or tracked-file mutations in a
  read-only review. Do not silently run tests against production resources.
- Report exact commands and pass/fail/skip/block status. Distinguish introduced
  regressions from evidenced unrelated baseline failures; do not fix the latter.

## Deliver the review

- Lead with actionable findings, ordered by severity. Separate correctness
  blockers, maintainability suggestions, and optional nits. If none, say so and
  state residual risks or unverified behavior rather than manufacturing findings.
- Give each finding an exact current `path:line` (or smallest useful range), the
  concrete failure/impact, and supporting evidence. Mark uncertainty explicitly.
- Draft ready-to-use comments in a respectful questioning tone, for example:
  “Should we ...?” or “Just for my understanding, ...?” Explain why it matters;
  do not let polite wording obscure a genuine blocker.
- Combine duplicate observations into one comment; avoid repeated comments at
  every call site. Keep speculative concerns separate from confirmed defects.
- Summarize references used, verification, limitations, and suggested next steps.
  Present comment drafts for approval before any GitHub publication or code edit.
