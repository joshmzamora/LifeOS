# Runtime architecture, data flow and failure boundaries

Read alongside `README.md` and `docs/FILE_INDEX.md`. Paths are relative to repository root.

## Technology and composition

`apps/web` is Next.js 16 / React 19 App Router packaged with OpenNext for Cloudflare Workers. `apps/web/custom-worker.ts` forwards requests into `apps/web/src/worker` Durable Objects and the OpenNext handler. `apps/web/wrangler.jsonc` declares `LIFEOS_USERS` and `LIFEOS_CALENDAR_FEEDS` SQLite Durable Object bindings. `packages/core` owns domain types, `packages/commands` defines typed commands/proposals and `packages/scheduler` contains deterministic scheduling logic.

## Startup and navigation

`app/layout.tsx` loads **one stylesheet** (`app/lifeos.css`), initializes appearance and determines standalone/mobile mode before interactive hydration. Sunset auto appearance uses the same Dallas solar function in the initial inline script and the hydrated app, refreshing each minute and after the page resumes. `app/page.tsx` mounts `LifeOSApp`, appearance/profile bootstrap, personal state sync, native Calendar hooks and the service-worker registrar.

`LifeOSApp` creates calendar, profile, navigation, entity-store and shared-To-Do hooks. `lifeos-workspace-views.tsx` retains visited views with React Activity; Upcoming is eager, while My Calendar (Week) and secondary screens load on demand. The main Calendar navigation opens Upcoming; the My Calendar switch preloads Week on hover, focus or touch. An explicit `?view=week` still works, but an old saved Week default without an explicit URL opens Upcoming. To Do and UTD bundles are also warmed separately after first paint, using idle time where supported, while other destinations preload on navigation intent rather than downloading every workspace during hydration. Hidden screens are retained only after a visit. Their expensive child trees are memoized against stable data and callbacks: active-tab changes update visibility without recomputing Upcoming recommendations, To Do lists, or Week calendar layouts. Week data merging is memoized by snapshot and shared task identity; the pure Week and Upcoming model builders are memoized by their actual data/filter inputs. Internal component state and task/event changes still render normally. React Activity reconnects effects upon revealing a screen, so Upcoming throttles its automatic event load and reuses recent availability responses across quick tab switches, while explicit refresh and changed event candidates remain supported. Optional chunk preloads swallow failures so an offline chunk cannot cause an unhandled rejection. Event/task editors, task details and the routine editor load only when opened.

Optional data warm-ups follow navigation paint and target the selected destination: Gym/Hours shortcuts do not request Dining menus. Campus status polling skips hidden browser tabs and checks cached freshness on focus/visibility return rather than forcing duplicate downloads. Scroll restoration bypasses smooth scrolling. `use-app-navigation.ts` restores URL/history view state. PWA launch overlay clears as soon as navigation is restored; the entity store can restore cached data and refresh remotely behind the visible screen. It has a finite fallback.

Gym screen wake locks belong to an open workout ID, not each mutable workout snapshot. Set edits reuse the lock, concurrent requests are deduplicated, and late results from closed/obsolete surfaces are released. Returning to a visible workout reacquires a released lock; unavailable browser wake locks never block logging.

## Data authority and storage

- **Cloudflare Durable Objects:** authoritative workspace/event/task/routine state. `src/worker/lifeos-user.ts` and inherited worker classes implement server behavior; SQL Durable Object state and migrations are sensitive.
- **Client entity store:** `lib/hooks/use-lifeos-store.ts`, `lib/storage/worker-repository.ts` and IndexedDB caches restore last known data, then reconcile. Offline mutations remain queued until confirmed; never discard user edits as a UI cleanup.
- **Shared To Do:** `lib/hooks/use-shared-todos.ts` uses optimistic local queue, profile-scoped cached snapshots, live WebSockets and 60-second reconciliation. A queued operation whose physical storage-key suffix disagrees with its validated operation ID is ignored but retained for manual recovery, preventing an endless sync replay. For `josh`, API (`app/api/shared-todos/route.ts`) and WebSocket (`custom-worker.ts`) route all valid device workspaces to the original shared Durable Object `lifeos-shared-josh-todos-v1`. The original device workspace ID travels only as an internal migration header; `worker/lifeos-user-with-shared-todos.ts` reads old task snapshots, merges missing tasks and stores a per-source marker transactionally before serving new data. Source workspaces are never deleted; differing same-ID edits are kept as recovered task copies. Joel, Arav and none remain per-workspace. Client marks its cache with the target scope to prevent stale private revisions from masking shared data. No authentication for Josh is supplied; anyone using that profile can access the original shared list.
- **Profiles:** `lib/storage/profile-storage.ts`, `lib/personalization/`, personal-state sync. Storage keys with `shared-josh-todos`, old task IDs, import markers and tombstones are compatibility structures; they cannot be renamed casually. Josh may migrate legacy unscoped `lifeos.*` keys, but the storage adapter must never enumerate, migrate, or delete unrelated browser keys. Cross-tab storage-event translation likewise accepts only the active profile's keys, LifeOS-owned Josh legacy keys, and shared identity keys; unrelated applications' events are ignored.

## Mutation paths

Entity changes typically travel client proposal helper -> API route -> Worker Durable Object -> validated apply/revision/invalidation -> refreshed UI. Some shared tasks use a separate idempotent operation stream. Read current mutation tests before changing either. `WorkSessions` represent scheduled task placements separately from the task's intent.

### Gym manual recovery and conflict UI

Gym exposes a per-profile backup export/import in History. Backups contain a `profileId` and a `state` object; imports require an exact matching selected profile before merging sessions. Same-ID histories with different contents are retained as stable extra device copies. The current workspace sync conflict action fetches the authoritative remote Gym state, archives both originals in workspace-scoped IndexedDB and explicitly merges histories, divergent same-ID routines, and unfinished active sessions with revision checking; a 409 cannot silently overwrite the other device. Routine conflicts are retained as editable recovery copies under stable IDs; secondary unfinished workouts live in the optional `recoveredActiveWorkouts` Gym snapshot field until resumed from Gym Home, never as fabricated completed logs. Device weights and bodyweight are converted to the remote unit before merging; switching Gym units also converts recovered drafts. A live local edit begun during network hydration is queued, not replaced by the response. A Joel session in another unlinked workspace requires an export from the old Joel installation; source browsing and GitHub do not contain those private sessions.

### Gym personal-state concurrency

The existing personal-state IndexedDB cache keeps pending Gym updates dirty on 409 revision conflicts. Unlike less-sensitive namespaces, Gym **does not** automatically resubmit its whole snapshot with the newer server revision: doing so could delete or overwrite another device's workouts. The remote version is archived in the existing workspace conflict store, and an in-app warning surfaces the unresolved difference. Save acknowledgments use an IndexedDB transaction so an in-flight cloud response cannot clear locally changed data. Independent Josh, Joel and Arav workspaces remain distinct; no public shared Gym key is introduced.

### Personal-state hydration safety

Overlapping flush requests for the same workspace and personal-state namespace share one in-flight upload. This prevents simultaneous hydration, reconnect and debounce flushes from racing their revision checks; a later flush can retry after the current attempt settles. Other namespaces and workspaces remain independent.

Across Gym, preferences, academics, To Do, trackers and Upcoming, the workspace sync hook rechecks local state after asynchronous startup hydration and periodic remote reconciliation. If a user edited that namespace while the network request was pending, the latest local payload is queued for synchronization instead of applying the stale remote response. This protects in-flight edits independently of the IndexedDB dirty-record safeguard.

### Gym-specific recovery

Gym is a profile-scoped local snapshot paired with the existing workspace `gym` namespace in `use-workspace-personal-state-sync.ts`. It is not a second independent cloud database. Personal-state client caches dirty payloads in IndexedDB and attempts reconciliation with the workspace Durable Object. A missing or unreadable local Gym value is **not** treated as valid default data for cloud overwrite. The runtime does not save a fallback on initial mount and listens for `lifeos:personal-state-applied` after remote hydration. `saveGymState` preserves raw unreadable bytes under `lifeos.gym.unreadable-backup.v1` before replacement, and returns failure for user-visible save warnings. Existing profile and workspace identifiers remain unchanged. This does not auto-link independent workspaces on separate devices.

## External public sources

- **UTD:** `lib/integrations/utd`, API routes under `app/api/integrations/utd/`, and `components/utd-*`. Status, dining, and events can fail separately. Dining menu uses `client-view-cache.ts` with per-day keys and stale-while-revalidate; do not serially gate menu on status fetches. Published overnight dining hours carry into the next calendar day only until their closing time; a future evening window must not mark a venue open after midnight. Future-dated cache entries are invalid (to recover from device clock corrections), and an expired in-memory snapshot may be replaced by a fresher profile-scoped browser-storage copy from another tab.
- **Outlook:** `lib/integrations/outlook`, `app/api/outlook/ics/`, Calendar feed routes. Permissions, opt-in and read-only external boundaries are documented in the integration README. ICS weekly recurrences with a valid `COUNT` are imported as finite occurrences because LifeOS's recurrence model cannot represent an occurrence limit; cancelled instances still count toward that limit. Invalid counts import only the first event with a warning, never an unbounded recurrence. Do not reinstate a separate Inbox UI because legacy integrations mention it.
- **Upcoming:** external event discovery is candidate data until explicitly added as a Calendar event.

## PWA, caching and retired push cleanup

`public/sw.js` owns shell/cache fetch handling. The root (`/`) navigation returns the cached app shell immediately when available, with a background fetch refreshing that shell for the next launch. This fast path may briefly serve the previous version until the next opening, so cache-version updates remain important. Without a cached root, navigation uses the network. Other paths remain network-first and fall back to cached content on temporary HTTP 500, 502–504 or Cloudflare 520–524 errors, or network failure; their deliberate 4xx responses and non-navigation requests retain the original behavior. Without a cached shell, the server error is returned unchanged. `components/service-worker-registrar.tsx` unsubscribes legacy browser push subscriptions and dismisses old notices. `components/mobile-pwa-launch-screen.tsx` controls temporary startup presentation. The Durable Object alarm hook only deletes alarms left by older deployments. Notification coordination/client/action/delivery modules and the browser notification API route have been removed.

## Common failure diagnosis

1. Check branch, deployed revision and service-worker version before assuming a mobile UI code regression.
2. Separate **loading first data** from **refreshing already visible cached data**.
3. Check profile/workspace identity and whether an endpoint is intentionally unauthenticated/public.
4. Trace UI event -> hook -> client request -> API forwarder -> Durable Object -> projection/cache; do not patch only the rendered symptom.
5. Verify failed network/permission paths do not erase local drafts, saved data or allow duplicate imports.
6. Keep manual deployments separate from code changes.
