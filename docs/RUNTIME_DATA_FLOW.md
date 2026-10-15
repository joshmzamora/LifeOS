# Runtime architecture, data flow and failure boundaries

Read alongside `README.md` and `docs/FILE_INDEX.md`. Paths are relative to repository root.

## Technology and composition

`apps/web` is Next.js 16 / React 19 App Router packaged with OpenNext for Cloudflare Workers. `apps/web/custom-worker.ts` forwards requests into `apps/web/src/worker` Durable Objects and the OpenNext handler. `apps/web/wrangler.jsonc` declares `LIFEOS_USERS` and `LIFEOS_CALENDAR_FEEDS` SQLite Durable Object bindings. `packages/core` owns domain types, `packages/commands` defines typed commands/proposals and `packages/scheduler` contains deterministic scheduling logic.

## Startup and navigation

`app/layout.tsx` loads **one stylesheet** (`app/lifeos.css`), initializes appearance and determines standalone/mobile mode before interactive hydration. `app/page.tsx` mounts `LifeOSApp`, appearance/profile bootstrap, personal state sync, native Calendar hooks and the service-worker registrar.

`LifeOSApp` creates calendar, profile, navigation, entity-store and shared-To-Do hooks. `lifeos-workspace-views.tsx` retains visited views with React Activity; Week is eager, other screens are loaded as used. `use-app-navigation.ts` restores URL/history view state. PWA launch overlay is tied to restored navigation plus the entity store's **first** usable cached or live snapshot; it has a finite fallback.

## Data authority and storage

- **Cloudflare Durable Objects:** authoritative workspace/event/task/routine state. `src/worker/lifeos-user.ts` and inherited worker classes implement server behavior; SQL Durable Object state and migrations are sensitive.
- **Client entity store:** `lib/hooks/use-lifeos-store.ts`, `lib/storage/worker-repository.ts` and IndexedDB caches restore last known data, then reconcile. Offline mutations remain queued until confirmed; never discard user edits as a UI cleanup.
- **Shared To Do:** `lib/hooks/use-shared-todos.ts` uses profile/workspace scoped requests, live transport, a local optimistic queue and browser cache. API: `app/api/shared-todos/route.ts`; authoritative server: `worker/lifeos-user-with-shared-todos.ts`. Settings offers a profile-qualified **To Do-only** capability link (`?view=settings&todo-sync=...`), constructed and parsed in `lib/todos/todo-sync-link.ts`. Opening the link consumes/removes its URL parameter and stages the existing guarded merge for explicit one-tap confirmation (never upload tasks merely because a link was visited); installed standalone PWAs can paste or read the private link from the clipboard within their own storage context. The receiving device imports non-conflicting tasks via idempotent operations into the target task Durable Object, verifies the final result, and stores a linked task workspace ID. Pending queued edits or divergent same-ID tasks block linking. The Calendar, routines, and personal-state workspace remain unchanged; original task workspace is retained for recovery. Without authentication, anyone who receives the private link can access that workspace. Scheduled task sessions across different Calendar workspaces are not consolidated.
- **Profiles:** `lib/storage/profile-storage.ts`, `lib/personalization/`, personal-state sync. Storage keys with `shared-josh-todos`, old task IDs, import markers and tombstones are compatibility structures; they cannot be renamed casually.

## Mutation paths

Entity changes typically travel client proposal helper -> API route -> Worker Durable Object -> validated apply/revision/invalidation -> refreshed UI. Some shared tasks use a separate idempotent operation stream. Read current mutation tests before changing either. `WorkSessions` represent scheduled task placements separately from the task's intent.

## External public sources

- **UTD:** `lib/integrations/utd`, API routes under `app/api/integrations/utd/`, and `components/utd-*`. Status, dining, and events can fail separately. Dining menu uses `client-view-cache.ts` with per-day keys and stale-while-revalidate; do not serially gate menu on status fetches.
- **Outlook:** `lib/integrations/outlook`, `app/api/outlook/ics/`, Calendar feed routes. Permissions, opt-in and read-only external boundaries are documented in the integration README. Do not reinstate a separate Inbox UI because legacy integrations mention it.
- **Upcoming:** external event discovery is candidate data until explicitly added as a Calendar event.

## PWA, caching and push retirement

`public/sw.js` owns shell/cache fetch handling. `components/service-worker-registrar.tsx` unsubscribes legacy pushes. `components/mobile-pwa-launch-screen.tsx` controls temporary startup presentation. Worker push coordination returns retired/unavailable, and scheduled alarms do not send notifications. Old notification modules may still compile for schema and history; they are not active product features.

## Common failure diagnosis

1. Check branch, deployed revision and service-worker version before assuming a mobile UI code regression.
2. Separate **loading first data** from **refreshing already visible cached data**.
3. Check profile/workspace identity and whether an endpoint is intentionally unauthenticated/public.
4. Trace UI event -> hook -> client request -> API forwarder -> Durable Object -> projection/cache; do not patch only the rendered symptom.
5. Verify failed network/permission paths do not erase local drafts, saved data or allow duplicate imports.
6. Keep manual deployments separate from code changes.
