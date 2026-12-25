# LifeOS Durable Object chain

**Authoritative server state.** Read `AGENTS.md` here and `docs/STATE_COMPATIBILITY.md` before changing any storage or routing. `apps/web/custom-worker.ts` exports `LifeOSUserWithSharedTodos` as the binding named `LifeOSUser`.

Inheritance chain:

```text
LifeOSUser (lifeos-user.ts): base workspace entities, change sets and retired-alarm cleanup
    ↓
LifeOSUserWithPersonalState (lifeos-user-with-personal-state.ts): namespaced personal state
    ↓
LifeOSUserWithCalendarFeed (lifeos-user-with-calendar-feed.ts): feeds, event discovery, availability
    ↓
LifeOSUserWithSharedTodos (lifeos-user-with-shared-todos.ts): shared task ops, migration, WebSocket fan-out
```

Every subclass can override `fetch` and delegate to `super.fetch`. Route behavior is therefore not fully described by one file. Do not bypass the profile/workspace routing in `custom-worker.ts` or introduce a second Durable Object for the same logical task state. Preserve SQLite revisions, tombstones, migration flags and idempotent operation IDs.

Notification delivery/coordination and Notes APIs are retired and removed. The base Durable Object keeps only a delete-only alarm hook so older stored alarms cannot reactivate delivery. Existing historical note/audio rows are not deleted by this cleanup.

`profile-lock.ts` is not a subclass: `LifeOSUserWithSharedTodos` asks it before every other path, so nothing in the list's object is reachable while the list is locked. New paths belong after that check. See `docs/PROFILE_LOCK.md`.

Tests near this directory include `shared-todos.test.ts` and worker contract tests; also see `lib/storage/`, `lib/hooks/`, and `server/` tests.
