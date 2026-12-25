# Persistence, identity and migration safety

`dining_menus` (table in the `lifeos-dining-menus-v1` object) is only a cache of public menus and may be dropped.

Unused since 2026-12-16 but never deleted from devices: `lifeos.study.v1`, `lifeos.outlook.study.calendars.v1` and `lifeos.outlook.calendar.private-link.v1` (Track's removed Study section).

Use alongside `docs/RUNTIME_DATA_FLOW.md`, `apps/web/src/lib/storage/AGENTS.md`, `apps/web/src/worker/AGENTS.md`, and current code/tests. Storage compatibility takes precedence over removing "unused"-looking history.

## Authority: which copy wins?

- **Server workspace snapshot:** SQLite Durable Object (`worker/lifeos-user.ts` and subclasses). Do not invent a new browser-only source of truth.
- **Entity cache:** `lib/hooks/use-lifeos-store.ts` with `lib/storage/indexed-db-snapshot-cache.ts`. Cached/offline state improves first paint; the server still resolves the current revision. Unsynced user actions must be projected instead of discarded.
- **Shared To Do:** `lib/hooks/use-shared-todos.ts` queues optimistic operations in `lib/todos/todo-local-store.ts`. `lib/storage/shared-todos.ts` validates and projects operations. `worker/lifeos-user-with-shared-todos.ts` owns authoritative state, idempotency, tombstones, migration and live fan-out.
- **Shared suite:** `lib/hooks/use-shared-suite.ts` queues optimistic operations in the profile-scoped `lifeos.shared-suite.queue.v1` key. `lib/storage/shared-suite.ts` validates and projects operations (instances, XP ledger, optional `pet` and optional `chores`). `worker/lifeos-user-with-shared-suite.ts` owns authoritative suite state, idempotency and live fan-out in its own `lifeos-shared-suite-v1` Durable Object.
- **Personal state:** `worker/lifeos-user-with-personal-state.ts` keeps namespaced state separate from generic event/task entities. `lib/storage/profile-storage.ts` scopes browser-side preferences and recovery snapshots. If a queued IndexedDB upload remains dirty after a failed flush, hydration must retain those unsent edits across every namespace instead of replacing them with a newer cloud read; clean caches can still accept newer cloud state.

## Workspace and profile scope

`lib/storage/workspace.ts` resolves the workspace ID and bridge cookie. `lib/storage/profile-todos-routing.ts` requires an allowed profile (`josh`, `joel`, `arav`, `none`) with a valid workspace identifier for shared To Do routing. A legacy physical key containing `shared-josh-todos` does **not** mean all profiles should use Josh's data. Workspace names starting with `lifeos-` are Pod's fixed shared stores; `isDeviceWorkspaceId` (`lib/storage/workspace-identity.ts`) keeps them out of private routes, device pairing and To Do recovery, which accept only a device's own key. Profile switches intentionally remount/reload scoped clients. Do not lift browser storage reads into module initialization or server rendering.

- Original Josh zero-setup sync is explicitly restored. A known shared workspace ID `lifeos-shared-josh-todos-v1` is used for Josh tasks across all devices (no authentication). Since 2026-12-16 Joel and Arav have the same arrangement in `lifeos-shared-joel-todos-v1` and `lifeos-shared-arav-todos-v1`; `none` stays per-device. To Do works independently of optional device pairing. Explicit private pairing keeps the original calendar workspace and local queues recoverable on the joining device. Old profile-scoped browser keys (`lifeos.todo-linked-workspace.v1`, queue, snapshot cache) and per-device server workspaces remain readable as recovery sources. Worker migrations are one-time per source and insert-only, with divergent same-ID copies preserved separately and deleted-task tombstones respected. A failed source recovery (including one slower than 3 seconds) never blocks the shared list: requests are served, the source list and its missing marker stay as they were, and the next request retries. Until it succeeds, that source's rows in `shared_todo_pending_recovery` record the task versions the shared list has had, tasks the device re-added, restored tasks and its held edits. A late recovery uses them so it does not restore deleted tasks, drop newer edits or add a stale copy of a task already shared; versions that really differ are both kept. An untouched copy the device re-added meanwhile is replaced by its recovered task, the one exception to insert-only. Do not drop that table while rows remain. The cache must not trust a private list’s revision as a shared-list revision. **Privacy warning:** anyone selecting a profile can read/write its shared list until an access-control mechanism is introduced.
- Shared suite is the second explicit exception, chosen by the user: `lifeos-shared-suite-v1` is the one suite workspace for josh/joel/arav (no authentication, honor system — anyone picking one of the three profiles can read/write it and post XP as anyone). Suite routing (`lib/storage/shared-suite.ts`, `suiteRoute`) accepts only those three profiles; `none` is rejected, and the browser workspace id is liveness proof only. The suite queue key (`lifeos.shared-suite.queue.v1`), snapshot cache, operation/event ids, `shared_suite_ops`/`shared_suite_snapshot` tables and the snapshot `epochMonday` are compatibility structures; do not rename them. Nothing migrates: existing To Do tasks, custom chores, Gym state and profile keys are untouched, and suite instances are new authoritative state generated idempotently by instance id inside the new Durable Object (tables created by `LifeOSUserWithSharedSuite`'s constructor).

## Explicitly preserve

- Historical physical storage keys and namespaced profile mappings.
- To Do task markers: unmarked = Personal; `personal:<encoded name>` = named Personal list; academic markers have separate meaning (`academic:name:<encoded name>` for a class made in To Do, `academic:custom-<words>-<time>` before 2026-12-24; never rewrite either); unknown markers must remain unknown.
- A To Do task's `notes` is one string: list line, order line, `Legacy To Do ID:` lines, then the person's text. An `update` that sends `patch.notes` always sends the full text, and may add top-level `notesParts` (`list`, `order`, `text`) naming what the person changed; `mergeTodoNotes` then takes only those lines and keeps every other saved line exactly. Without the field (older apps, older queued changes, a rolled-back Worker) the whole string is replaced. Keep the field outside `patch`: a rolled-back Worker copies `patch` from `shared_todo_pending_recovery` onto the task. Order numbers may be fractional or negative.
- A task's `due` is the last instant of its day in Dallas. Older values are the end of the day where the phone was. `lib/dates/due-day.ts` reads both as the picked day; never rewrite saved values.
- Offline queue records, optimistic operation IDs, import markers and tombstones; deduplication depends on them.
- Shared-suite queue/snapshot keys, operation and XP event ids, `shared_suite_ops`/`shared_suite_snapshot` tables, and the snapshot `epochMonday`.
- The optional snapshot `pet` field and the `rename-pet` operation. Snapshots without `pet` are valid and show the default name, Tide; an invalid name is dropped, not repaired. The orca keys (`lifeos.orca.seen.v1`, `.shown.v1`, `.milestones.v1`, `.visit.v1`) are device-local display memory only.
- The optional snapshot `chores` field (`SharedChore[]`, up to `SHARED_CHORE_LIMIT = 100`) and `save-chore` / `delete-chore` / `complete-chore` / `uncomplete-chore` operations. Snapshots before 2026-12-15 omit `chores` and normalize to `[]`. Repeating completions use `America/Chicago` calendar day/week/2-week/month boundaries; `save-chore` may carry `changed` (`title`, `assignee`, `repeat`), which marks an edit; older Workers ignore it, so every save still sends all fields; `uncomplete-chore` carries `completedAt` so a stale undo cannot clear a newer completion; finished one-offs are pruned after 14 days when adding new chores.
- Profile-scoped `lifeos.gym.save-mark.v1` and the optional `saveMark` and `sent` fields of cached personal-state records protect Gym from being replaced by a copy that lacks some of it (see `docs/RUNTIME_DATA_FLOW.md`). Never write one without the state it describes.
- Suite times: an operation keeps its phone's `at`, however late it arrives. When that is after the server's time or before 2020, that phone's clock is wrong, so the server uses its own time and keeps the phone's in the optional `claimedAt` beside `completedAt`. `uncomplete-instance` and `uncomplete-chore` match either one, and the chore XP event ID uses the phone's. Never refuse a change for its `at`: the queue is sent in order and would stick. Old plans and finished one-offs are pruned by the server's time.
- `parseSuiteSnapshot` checks every entry it reads, on the server and on the device. Damaged ones are repaired or left out one at a time (dates count from 1970 to 2100); the rest of the snapshot always stays. A field added to the snapshot must be checked there too.
- `pod.profile-pending.v1` records an unanswered first launch. Startup creates workspace keys before anyone chooses a profile. The next installed launch clears the marker if a profile or guest choice exists. Existing installs with prior data keep their selection. While it is set and nothing is chosen, the app is the private `none` profile.
- Who a browser is when `lifeos.personal-profile.v1` is missing (`startingProfileId` in `lib/personalization/personal-profile.ts`, also copied into the opening script in `app/layout.tsx`): first the bridge cookie, if there is no `lifeos.workspace`; then `none` while `pod.profile-pending.v1` is set; then Josh if any `lifeos.*` key exists, because data from before choices were saved is his; otherwise `none`. A new browser that opens the app saves `none` before the app writes its own `lifeos.*` keys, so it is never read as older data later. Existing devices are not rewritten.
- `pod.icon.v1` (the icon an install was added with) and `pod.front-door.v1` (looked around in this browser) belong to the device, not a profile. They stay outside the `lifeos.` prefix, which Josh's profile adopts.
- Table `chore_stickers` in the suite's Durable Object: ids are printed on paper and written to NFC tags, so never change them, the address `/t/<id>` or the chore keys `rotation:<template id>` and `added:<chore id>`. The snapshot doesn't hold them, so older Workers and apps are unaffected.
- The optional snapshot `plans` field (`SharedPlan[]`, up to `SHARED_PLAN_LIMIT = 60`) and the `join-plan` / `leave-plan` operations. Snapshots before 2026-12-22 omit it. A plan copies its event (title, times, all-day, place, page, photo, source), because the source drops it once it is over; plans leave a day after they end, when someone joins another. Links and photos must be `https:`.
- Profile-scoped `lifeos.preferences` (`lib/preferences/preferences.ts`): `normalizePreferences` supplies defaults for newly added customization fields (`tabs`, `startTab`, `gymLayout`, `choresLayout`, `tideBar`, `accent`, `textSize`, `lettering`, `corners`, `motion`) when reading older stored objects. `lettering` marks a copy saved since looks exist: always write it, and read copies without it through `withLook`. `tideTab` marks a copy saved since Tide has a tab: always write it. A copy without it that still has exactly the old four tabs, and shows Tide, gets the tab added.
- Saved My Calendar events, tasks and routines. Their screen was removed on 2026-12-11; the data and its formats were not.
- WorkSessions, event/task references and revision checks during migrations.
- SQLite schema and idempotent one-time migration flags; never delete tables to "reset" a failing view.
- Cached snapshots as fallback but not a license to overwrite later authoritative data.

- Private chore rounds: `set_chore_done` (`lib/todos/finish-chore.ts`) saves a check and its next round as one change. The next round's ID is the chore's with `:round:N`, which is how a second device or a retry finds it; keep that format. Rounds with other IDs came from earlier versions and are matched by title, due date and markers. Older clients still send `set_task_status` and `create_task`.
- Metadata key `chore_rounds_restored_v1`: the workspace was checked once for finished repeating chores whose next round was never saved. Its value lists the restored task IDs. Only a chore whose whole history is saved, with no other chore of the same name since, is restored, so a round someone removed stays removed.

## Worker inheritance map

`worker/lifeos-user.ts` (base entity/Durable Object)
→ `worker/lifeos-user-with-personal-state.ts`
→ `worker/lifeos-user-with-calendar-feed.ts`
→ `worker/lifeos-user-with-shared-todos.ts`
→ `worker/lifeos-user-with-shared-suite.ts` (shared-suite instances/XP; routes `/shared-suite*` before delegating to `super.fetch`).

`custom-worker.ts` exports the most derived class as `LifeOSUser`, so read the entire fetch-override chain when changing a route; `super.fetch(request)` may handle paths in an ancestor. Notes and notifications are retired and their routes are removed. Existing legacy SQL/KV rows are left untouched rather than deleted; The `legacy-main-2026-10-15` tag preserves the historical implementation if recovery is ever required.

## Safe change protocol

1. Record the exact affected storage key, SQL table, data shape, and last-known consumers.
2. Determine whether it is authoritative, derived, cache, migration, or archival-only; do not guess from filename.
3. Read existing tests for offline recovery, profile separation, duplicate writes and migration.
4. Add backwards-compatible read / versioned migration before new write behavior; never mutate past user state silently.
5. Test old-data → new-data, interrupted migration, duplicate retry, offline edits, cross-profile isolation, and no-loss fallback.
6. Explain why old code remains or can be deleted. Removing retired feature code must not delete unrelated persisted entities or archival rows.

## Red flags for agents

A "faster" fix that ignores optimistic state, a UI refactor that renames list markers, a new client-side copy of the authoritative DB, or a CSS change that triggers storage reset is not acceptable. Review server and client together before merging those changes.
