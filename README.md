# LifeOS

LifeOS is an AI-independent personal scheduling and task system built with Next.js and Cloudflare Workers. The app keeps calendar data, tasks, routines, WorkSessions, and profile-specific state under LifeOS control; deterministic application logic owns scheduling and mutations.

## Current product

The live top-level views are:

- **Calendar** — week calendar, event editing, work-session state, and direct add.
- **Upcoming** — UTD event discovery and calendar-fit checks.
- **To Do** — Personal tasks, class tasks, completed tasks, Daily tracking, offline queueing, and live shared sync.
- **Roommates** — roommate calendar comparison and chores.
- **UTD** — campus gym, hours, dining, and tracker surfaces.
- **More** — Profiles, Upcoming, and Settings.
- **Settings** — appearance, routines, planning preferences, and calendar feed/import settings.

There is intentionally no separate Today, Inbox, Coordinator, Notes, Plan Day, browser-assistant bridge, or workspace-backup UI in the current product. Do not route new work through those retired generations unless the product explicitly brings one back.

## Architecture

```text
apps/web/           Next.js App Router PWA + Cloudflare Worker entry point
packages/core/      Domain models and persistence contracts
packages/commands/  Typed command and life-change proposal contracts
packages/scheduler/ Deterministic scheduling logic
```

The Cloudflare Worker and SQLite Durable Objects are authoritative. Browser caches are convenience/offline layers, not sources of truth.

Tasks describe intent, deadline, priority, estimate, completion, and To Do list metadata. Concrete task placement lives in WorkSessions. Proposal-based mutations preserve deterministic validation and exact before/after state where that flow is used.

### To Do

The current To Do stack is intentionally split by responsibility. Mobile To Do uses one composer, a flat button menu (not dropdowns), and a document-style checklist:

- `apps/web/src/components/simple-todo-view.tsx` — UI and interaction state.
- `apps/web/src/lib/todos/simple-todo-model.ts` — list classification, ordering, and due-state rules.
- `apps/web/src/lib/todos/simple-todo-persistence.ts` — tab/custom-class state and old simple-To-Do migration reads.
- `apps/web/src/lib/todos/todo-local-store.ts` — offline queue, snapshot cache, and import markers.
- `apps/web/src/lib/todos/use-simple-todo-task-creation.ts` — task creation and old simple-To-Do migration.
- `apps/web/src/lib/hooks/use-shared-todos.ts` — profile/workspace-scoped sync orchestration and live updates.
- `apps/web/src/lib/storage/shared-todos.ts` — validated operation format and deterministic projection.
- `apps/web/src/worker/lifeos-user-with-shared-todos.ts` — authoritative persistence, tombstones, WebSocket fan-out, and best-effort legacy Josh recovery.

Physical browser keys containing `shared-josh-todos` are legacy key names and intentionally remain stable. Profile isolation comes from `profileLocalStorage()`.

## Local development

Requirements: Node.js 22 and npm.

```bash
npm install
npm run dev
```

`npm run dev` builds the OpenNext Worker bundle and runs Wrangler with local Durable Object storage.

For UI-only work with Next.js fast refresh:

```bash
npm run dev:ui
```

Cloudflare-bound API routes are intentionally unavailable in UI-only mode.

Before merging or handing off a change:

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run build:worker
```

**CI is manual-only**: `.github/workflows/ci.yml` uses `workflow_dispatch`, not automatic push/PR triggers. Run checks explicitly and report anything not run. The documentation index has a separate `npm run docs:check` consistency check and `npm run docs:test` for its generator; stage new files before refreshing with `npm run docs:index`.

## PWA behavior

Desktop browsers run LifeOS directly. Phones and tablets are designed around the installed PWA. The service worker, install handoff, editor recovery, and native touch gestures are active parts of the current app.

The browser keeps a workspace identifier and last-known-good local state where needed for recovery/offline reads. Durable Object data remains authoritative.

## Deployment

To exercise the production Worker bundle locally:

```bash
npm run preview --workspace @lifeos/web
```

For a manual Cloudflare deployment:

```bash
npx wrangler login
npm run deploy --workspace @lifeos/web
```

Node.js 22 is pinned in `.node-version`.

## Development rules

- Prefer the canonical implementation over compatibility shims or another CSS override layer.
- All application styles live in `apps/web/src/app/lifeos.css` (imported once by the root layout). Use `.lifeos-page-title`, `.lifeos-segmented`, `.lifeos-panel`, `.lifeos-action`, and `.lifeos-field` for shared typography, tabs, panels, buttons, and inputs; do not create per-page or CSS Module files.
- Delete superseded UI generations instead of keeping multiple ways to do the same job.
- Keep browser storage access out of React render paths; client components can still be server-rendered.
- Keep scheduling deterministic and provider-independent.
- Keep imports/recovery paths explicit and backward-compatible where persisted user data depends on them.
- Add regression tests for real contracts and root causes, not source-string snapshots of old implementations.

AI agents: start with `AGENTS.md` and `docs/AI_HANDOFF.md`. For bug diagnosis see `docs/AI_DEBUGGING_RUNBOOK.md`; for persistence/migrations see `docs/STATE_COMPATIBILITY.md`; for checks and manual deployment see `docs/VALIDATION_AND_RELEASE.md`. Current product, runtime, and every-file navigation live in `docs/CURRENT_PRODUCT_CONTRACT.md`, `docs/RUNTIME_DATA_FLOW.md` and `docs/FILE_INDEX.md`. The nearest scoped `AGENTS.md` explains module-specific constraints. Manual deployment only.

## Roadmap

Potential future work should build on the existing typed command/proposal and deterministic scheduling layers instead of restoring removed UI generations. Potential additions include authenticated multi-device workspaces and additional native integrations. Calendar import currently lives in the Outlook ICS integration rather than a separate import package.

## License

[MIT](LICENSE)
