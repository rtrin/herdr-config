# Cozy: project instructions

## Architecture and scope

- Active client: standalone SwiftUI app, `apps/ios/Cozy.xcodeproj`, scheme
  `CozyNative`, iOS 17+. Do not revive archived cross-platform code.
- TypeScript backend API/worker: `apps/server`; shared contracts:
  `packages/contracts`. Follow surrounding conventions and keep changes scoped.
- Read `README.md`, `docs/mvp-implementation-status.md`, and relevant design/
  native validation notes before changing behavior. UI generation is currently
  offline in the active native client; never claim live provider integration.
- `.agents/skills` supplies Supabase and Postgres guidance. Load the applicable
  skills before database/security work. Do not modify hosted schema/data merely
  to make a test pass. Preserve private assets and backend-only credentials.

## Setup and checks

Node >=22.13 and the installed lockfile are required. `npm ci` changes installed
dependencies and needs explicit setup approval; never silently install tools.

- Backend/contracts: `npm run lint`, `npm run typecheck`, `npm test`,
  `npm run build`. Use npm scripts: `npm test` builds contracts first.
- Native design checks: `npm run ios:design-lint`.
- Native build/tests: prefer XcodeBuildMCP, first verify session defaults;
  project/scheme above, discover an available iOS simulator. The existing npm
  `ios:build` / `ios:test` scripts assume iPhone 18 Pro; report missing devices.
- Database: `npm run test:db` requires the local Supabase stack. The separate
  `npm run test:postgres` uses disposable native Postgres. Mocks do not replace
  these checks. Starting/resetting a database is not routine test authorization.
- Choose the `.opencode/agentic.json` profile matching the change. Small is
  backend-only; normal/high also require native design/build/test checks.
  Database changes additionally require local integration verification; if its
  dependencies are unavailable, report blocked, not a complete high-risk pass.

## Run and exercise behavior

Launch the native app on an iOS simulator and exercise the changed screen/flow.
Capture and read a screenshot of the final state. Backend-only work needs real
route/worker checks appropriate to acceptance criteria. For backend development,
`npm run dev:api` and `npm run dev:worker` start local processes; ports and
credentials are in README/.env.example. Do not read real secrets without access
approval or copy service-role keys into the app.

## Risk and completion

Use small/normal/high lanes from the agentic-workflow skill. Auth, schema,
credits/billing, deletion/privacy and security need a reviewed plan and explicit
human plan approval. No commits, pushes, merges, deployments, paid generation,
remote migrations or destructive cleanup without a separate explicit request.
Completion requires acceptance evidence, all relevant checks, final-diff review
for normal/high changes, and an honest list of unverified/live-service gaps.

## Repository boundary

Check Git discovery and status at task start; the checkout appeared during
setup and may contain concurrent user work. Do not initialize Git, invent a
remote, commit existing files or manufacture a baseline automatically. Queued
write/worktree tasks require a real, clean source checkout and a committed
verification profile. A dirty/missing checkout must stop queued writes;
read-only investigations and supervised in-place work remain possible.
