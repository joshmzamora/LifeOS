# To Do ownership and invariants

Start with `AGENTS.md` here, the root `AGENTS.md`, and `docs/CURRENT_PRODUCT_CONTRACT.md`.

- **Model:** `simple-todo-model.ts` controls Personal/class/named list markers and grouping.
- **Preferences/migration:** `simple-todo-persistence.ts` and `use-simple-todo-lists.ts` keep selected list names, empty lists and older local UI preferences.
- **Creation:** `todo-draft.ts` and `use-simple-todo-task-creation.ts` handle multiline drafts and persistence requests; partial failure must not duplicate completed lines.
- **Client state:** `todo-local-store.ts` and `lib/hooks/use-shared-todos.ts` own cached tasks, optimistic operation queue, live updates and reconnects.
- **Server state:** `worker/lifeos-user-with-shared-todos.ts` owns authoritative tasks, tombstones and one-time migrations.
- **UI:** `components/simple-todo-view.tsx`, `todo-task-composer.tsx`, `simple-todo-task-document.tsx`, `simple-todo-task-list.tsx`. Mobile is a plain checklist with one add bar and a flat menu, **no dropdown navigation**.

A checkbox update and inline rename must work offline without losing data or duplicating queued commands. Unmarked tasks remain Personal; unknown markers cannot be remapped silently. Profile and workspace boundaries apply to every storage/cached change. Tests should cover switching lists while typing, multiline create, partial failure, replay/reconnect, and completed view.
