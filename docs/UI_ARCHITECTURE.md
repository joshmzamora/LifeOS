# LifeOS UI architecture — current

Updated 2026-10-14. Root `AGENTS.md`, `AI_HANDOFF.md`, and `FILE_INDEX.md` are the agent entrypoints; historical research is not an active spec.

## Application entry and navigation

`apps/web/src/app/layout.tsx` imports **only `./lifeos.css`**, defines root metadata and initializes appearance/standalone. `app/page.tsx` mounts LifeOS, profile/appearance sync, Calendar helpers and the service-worker registrar.

`components/lifeos-app.tsx` composes the shell, hooks, editor sheets, and workspaces. `lib/hooks/use-app-navigation.ts` owns history, route and scroll restoration. `components/navigation.tsx` lists the view IDs `week`, `upcoming`, `todo`, `roommates`, `utd`, `more`, `settings`. `components/lifeos-workspace-views.tsx` retains visited React Activity views and lazy-loads secondary destinations. Do not add alternate app/navigation stacks.

`components/lifeos-navigation-shell.tsx` owns the desktop sidebar and mobile tabs. The global floating mobile + is rendered **only in Calendar (Week/Upcoming) after navigation restore**; it opens an event for the selected day, never generic + elsewhere.

The app shell owns the single primary `main` landmark. Retained and embedded surfaces use sections or divs inside it; embedded Track renders a section while its standalone form may own a main. Custom modal surfaces that cannot use the native `ModalSheet` dialog share `useModalFocus` from `components/modal-sheet.tsx` for focus entry, trapping, Escape handling, and opener restoration.

## Feature owners

| Screen | Canonical component(s) | Logic owner |
| --- | --- | --- |
| Calendar | `week-view.tsx`, `week-calendar-*.tsx` | `lib/planning/`, `lib/dates/` |
| Upcoming | `upcoming-view.tsx`, `upcoming-calendar-view.tsx` | `lib/planning/upcoming-*.ts` |
| To Do | `simple-todo-view.tsx`, `simple-todo-task-document.tsx`, `todo-task-composer.tsx` | `lib/todos/`, `lib/hooks/use-shared-todos.ts` |
| Roommates | `roommates-view.tsx`, `chore-board.tsx` | Chore model and profile state |
| UTD | `utd-hub.tsx`, `utd-campus-panel.tsx`, `utd-*-panel.tsx` | `lib/integrations/utd/` |
| Gym/Trackers | `gym-surface.tsx`, `tracker-dashboard-v2.tsx` | `lib/gym/`, `lib/trackers/` |
| Editors | `add-item-sheet.tsx`, `routine-sheet.tsx`, `todo-task-actions.tsx` | `lib/commands/`, `lib/items/`, `server/` |
| PWA | `mobile-pwa-launch-screen.tsx`, `service-worker-registrar.tsx` | `public/sw.js`, `lib/pwa/` |
| More and Settings | `lifeos-more-view.tsx`, `settings-view.tsx`, `mobile-profiles-surface.tsx` | `lib/preferences/`, `lib/personalization/` |

## CSS ownership (single entrypoint)

**All application CSS enters through `apps/web/src/app/lifeos.css`.** That entrypoint imports ordered layers in `app/styles/`: foundation/shared tokens, mobile shell, desktop/theme rules, shared component families, and late product/view-specific rules. `components/lifeos-style-classes.ts` maps class strings, but is **not** a CSS module. `globals.css`, `lifeos-ui.css`, `mobile-first.css`, `shared-presentation.css`, `desktop-web.css`, `dark-theme.css` and component CSS Modules are retired. Do not recreate them or add unordered override/refinement stacks.

Before editing: find all matching selectors in the canonical file and inspect later cascade rules, including iOS-specific overrides. Update one owner and validate light/dark, Safari/standalone and desktop behavior.

## Current UX invariants

Mobile To Do = flat button menu, no dropdown navigation, single composer and plain checklist. UTD = Dining default, per-day cached-first menu, independent data requests. Profiles, Roommates chore editing, confirmation sheets and Tracker dialogs preserve modal keyboard focus behavior. Settings' sticky section navigation follows the section entering the reading area. No push notifications. Installed mobile splash closes on readiness and fails open. Full acceptance contract: `docs/CURRENT_PRODUCT_CONTRACT.md`. Offline and Durable Object authority: `docs/RUNTIME_DATA_FLOW.md`.

## Validation

Check responsive layout, themes, safe areas, keyboard, offline/error states, navigation restoration and touch actions. Local lint/typecheck/tests/build are available; GitHub CI validates pushed PR/main revisions automatically. Do not manually dispatch CI or deploy without explicit user authorization.
