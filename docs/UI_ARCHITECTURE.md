# LifeOS UI architecture

This document describes the current product. `AGENTS.md` contains the coding workflow and detailed ownership rules.

## App and navigation

`app/page.tsx` mounts `LifeOSApp`, profile and appearance initialization, personal-state sync, Calendar gestures, and the service-worker registrar.

`components/lifeos-app.tsx` owns the app shell, view composition, editors, and mutation feedback. `lib/hooks/use-app-navigation.ts` owns URL/history navigation. `components/navigation.tsx` defines the visible destinations. The live view IDs are `week`, `upcoming`, `todo`, `roommates`, `utd`, `more`, and `settings`.

Visited views use React `Activity` to retain their state while hidden. Do not create an alternate phone app, navigation relay, or hidden DOM click bridge.

## Feature owners

- Calendar: `week-view.tsx` owns interaction/rendering; `lib/planning/week-view-preferences.ts`, `week-view-presentation.ts`, and `week-calendar-layout.ts` own persisted display state, labels/filtering, and geometry.
- Upcoming: `upcoming-view.tsx` and `upcoming-calendar-view.tsx` own the screens; `lib/planning/upcoming-calendar-preferences.ts` and `upcoming-calendar-presentation.ts` own display state and pure discovery presentation logic.
- To Do: `simple-todo-view.tsx` owns list navigation and task actions; `todo-task-composer.tsx` owns one shared add bar, per-destination drafts, and submission feedback; `lib/todos/todo-draft.ts` validates multiline input and preserves the unsaved suffix after partial failure. Model, migration, offline storage, and sync remain separate layers documented in the README. Named personal lists use `personal:<encoded name>` task markers and recover populated list names from synced tasks; empty list names are profile-scoped local preferences. Existing Personal and academic markers keep their meaning.
- Roommates: `roommates-view.tsx`, `chore-board.tsx`, and the Calendar comparison components.
- UTD: `utd-hub.tsx` owns the Gym/Hours/Dining tabs, history, retained panels, and per-tab scroll positions. `utd-campus-panel.tsx` owns cached campus data and feature composition; `lib/integrations/utd/campus-presentation.ts` owns pure date/status/dining matching helpers. Gym completion updates Trackers through `lib/trackers/tracker-storage.ts` instead of writing tracker storage directly. Dining is the default tab.
- Gym logging: `gym-surface.tsx` owns interaction/rendering; `lib/gym/gym-native-preferences.ts` and `gym-surface-helpers.ts` own persisted native preferences and pure calculations. `embedded-gym-surface.tsx` disables location settings and geofence auto-open explicitly for the embedded UTD surface without mutating saved coordinates.
- Trackers: `tracker-dashboard-v2.tsx` owns interaction/rendering; `lib/trackers/tracker-model.ts` owns schema/defaults/due-state math and `tracker-storage.ts` owns browser persistence.
- Item editor: `add-item-sheet.tsx` owns form/proposal interaction; `lib/items/item-form-defaults.ts` owns date/time defaults and conversions.
- Profiles and Settings: `mobile-profiles-surface.tsx` and `settings-view.tsx`.

The old four-part standalone shell, My UTD home, Today, Inbox, Coordinator, Notes, and Plan Day UI are retired. Avoid routing work through their historical names or restoring them as compatibility layers.

## Styling and cascade

The root layout loads `globals.css`, then `lifeos-ui.css`. Historical mobile compatibility bundles were removed; `lifeos-ui.css` now contains only shared global rules that are not owned by a feature or platform stylesheet.

The page imports feature presentation, shared presentation, `mobile-first.css`, desktop presentation, desktop Calendar geometry, and finally `dark-theme.css`. This ordering is deliberate.

- `globals.css`: resets, tokens, and base primitives.
- `shared-presentation.css`: shared desktop/phone presentation.
- `mobile-first.css`: phone shell, responsive layout, safe areas, density, and cross-feature phone rules.
- `desktop-web.css`: desktop shell and general desktop presentation.
- `desktop-calendar-outlook-final.css`: desktop Calendar geometry.
- `dark-theme.css`: theme tokens and theme-specific paint.
- Component CSS modules: styles owned by a single component.
- `trackers.css` and `utd-campus.css`: cross-component feature presentation. Calendar comparison, Gym, and To Do presentation belong in their component modules; shared shell rules belong in `lifeos-ui.css`.

The `utd-campus-*` DOM class names remain in the embedded campus panels so existing live geometry keeps its established cascade. They do not indicate a second navigation implementation.

Before adding global CSS, check the component module and existing feature owner. Keep one owner for each concern. Do not recreate `mobile-compat-*.css`, `mobile-minimal-content.css`, or other phone patch layers; update `css-ownership-contract.test.ts` if the import contract intentionally changes.

## Native behavior

`layout.tsx` owns standalone detection and mounts the native interaction components. `native-sheet-gestures.tsx` owns sheet drag-dismiss behavior. `native-app-chrome.tsx` owns keyboard/viewport state and native back/task gestures; their presentation lives in `mobile-first.css`. Calendar gestures and next-up behavior have their own mounted components.

Browser caches are recovery/offline conveniences. Cloudflare Durable Objects remain authoritative. Profile storage keys, import markers, tombstones, and recovery paths must not be renamed or deleted as cosmetic cleanup.

## Validation

Run lint, type checks, tests, and the production Worker build. For changes to mounted UI or the CSS cascade, verify desktop and installed phone layouts in both themes. Source contract tests share `src/test/read-source.ts`, which resolves fixtures relative to each test and normalizes Windows line endings.
