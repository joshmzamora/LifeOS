# LifeOS UI architecture

Updated 2026-12-15. Where each part of the screen lives and how the pieces connect. Behavior is specified in [`CURRENT_PRODUCT_CONTRACT.md`](./CURRENT_PRODUCT_CONTRACT.md); look in [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md) for styling and [`FILE_INDEX.md`](./FILE_INDEX.md) for every file. Paths below are under `apps/web/src/`.

## The screen, top to bottom

```text
app/page.tsx
└─ components/lifeos-app.tsx            shell: PreferencesProvider, SharedSuiteProvider, routes, editors
   ├─ lifeos-navigation-shell.tsx       desktop sidebar + phone dock (both render navigation.tsx; customizable tabs)
   └─ .app-main
      ├─ orca-bar.tsx                   Tide's toasts, and its strip when Tide isn't a tab
      └─ main.workspace
         └─ lifeos-workspace-views.tsx  keeps visited screens mounted (React Activity)
            ├─ events-view.tsx          Events tab: posters, rows, the event's sheet
            ├─ utd-hub.tsx              Gym tab (#gym: simple-gym.tsx or utd-gym-panel.tsx), Dining tab (#dining), Campus hours (#hours)
            ├─ roommates-view.tsx       Chores tab: simple-chores.tsx (Simple) or suite-chores-board.tsx + added + chore-board.tsx (Detailed)
            ├─ todo-workspace.tsx       To Do (More screen): document → task lists → Track
            └─ settings-view.tsx        Settings (More screen; settings-customize.tsx)
```

The current profile is a round button at the top right of every phone screen (`ProfileCorner` in `navigation.tsx`) and last in the sidebar. It opens `mobile-profiles-surface.tsx`: who you are with **Switch**, the screens that are not tabs (To Do, Campus hours, Tide, Settings) and UT Dallas links. Screens not in the tab bar open full screen with a Back link to the last tab.

## Navigation

| Concern | Owner |
| --- | --- |
| Tabs, `tabFor(view, section)`, `tabKeyFor`, `data-lifeos-tab` accent, inline tab editor | `components/navigation.tsx`, `lib/preferences/preferences.ts` |
| View IDs, history, deep links (`?view=`), scroll restore | `lib/hooks/use-app-navigation.ts` (`resolveView` maps retired IDs such as `week` and `more` to a live screen) |
| Opening a More screen from anywhere | dispatch `lifeos:open-screen` with `{ view, section }`; `lifeos-app.tsx` listens |
| Comet links in Profiles, sidebar and command palette | `components/comet-links.tsx` |
| Opening Profiles | dispatch `lifeos:open-profiles` (`detail.ask` for a new install's "Who are you?") |
| Background preloading | `lib/navigation/view-preload.ts` |
| Native gestures, dock hiding | `lib/pwa/native-app-chrome-*.ts` |
| Sheets, list rows, segmented controls, arriving content and check sprays | `native-motion.tsx` installs `lib/pwa/sheet-motion.ts`, `list-motion.ts`, `segment-motion.ts`, `entrance.ts` and `burst.ts` |
| The tab bar's highlight | `lib/pwa/dock-lens.ts`, driven by `navigation.tsx` |
| Vibes, color, lettering, corners, motion | `lib/preferences/vibes.ts`, `settings-customize.tsx`, tokens in `lifeos.css` section 1 |
| The mark, icons and launch images | `lib/brand/mark.ts` (drawings and colors), `lib/brand/manifest.ts` (what a page installs), `pod-mark.tsx`, `pod-icon.tsx`, `scripts/generate-brand-images.mjs` |
| The website and its demo | `app/get/`, `front-door.tsx` (the page), `front-door-demo.tsx` (the frame and its words); in the frame `app/get/demo/`, `pod-demo.tsx` and `lib/demo/`; the first-visit rule is in `app/layout.tsx`, the first launch in `lib/brand/first-launch.ts` |
| Screens sliding over a tab, swiping back | `lib/pwa/screen-motion.ts`; `lifeos-app.tsx` decides where Back goes |

`AppView` is `home | upcoming | roommates | utd | tide | todo | settings | stats`; `UtdSection` is `gym | hours | dining`. A tab is a view plus, for UTD, a section.

## Feature owners

| Screen | Components | Logic and data |
| --- | --- | --- |
| Home (desktop) | `home-view.tsx`, `home-cards.tsx`, `command-palette.tsx` | `lib/hooks/use-desktop.ts`, `lib/preferences/preferences.ts` |
| Events (view id `upcoming`) | `events-view.tsx` | `lib/events/` (`picks.ts` decides, `use-events.ts` loads, `event-text.ts` words), `app/api/events/` |
| Gym | `simple-gym.tsx`, `gym-set-list.tsx`, `gym-focus.tsx`, `gym-workout-sheets.tsx`, `gym-recap.tsx`, `utd-gym-panel.tsx`, `gym-surface.tsx`, `gym-home-view.tsx`, `gym-*.tsx` | `lib/gym/`, `lib/suite/post-xp.ts` |
| Chores | `roommates-view.tsx`, `simple-chores.tsx`, `chore-stickers.tsx` (what a sticker opens is `worker/chore-sticker-page.ts`), `suite-chores-board.tsx`, `chore-board.tsx` | `lib/hooks/use-shared-suite.ts`, `lib/storage/shared-suite.ts`, `lib/suite/`, `lib/todos/finish-chore.ts` |
| Tide | `tide-view.tsx`, `tide-water.tsx`, `tide-ocean.ts`, `tide-world.tsx`, `orca-model.ts`, `orca-bar.tsx`, `orca-scene.tsx`, `orca-renderer.ts` | `lib/suite/orca.ts`, `use-tide.ts`, `orca-memory.ts` |
| Dining and Campus hours | `utd-hub.tsx`, `utd-campus-panel.tsx`, `utd-dining-*.tsx`, `utd-hours-panel.tsx` | `lib/integrations/utd/` |
| To Do | `todo-document-*.tsx`, `simple-todo-*.tsx`, `todo-task-composer.tsx`, `todo-task-actions.tsx` | `lib/todos/`, `lib/hooks/use-shared-todos.ts` |
| Track | `tracker-dashboard-*.tsx` | `lib/trackers/` |
| Settings | `settings-view.tsx`, `settings-customize.tsx`, `appearance-preference.tsx`, `calendar-feed-settings.tsx`, `device-link-settings.tsx` | `lib/preferences/`, `lib/personalization/` |
| Pod stats (view `stats`, a page of Settings) | `pod-stats.tsx`, `pod-stats-notice.tsx` | `lib/stats/`, `worker/pod-stats.ts` |
| Editors & hold menus | `hold-menu.tsx`, `add-item-sheet.tsx`, `routine-sheet.tsx`, `todo-task-actions.tsx`, `modal-sheet.tsx`, `confirm-action-sheet.tsx` | `lib/commands/`, `lib/items/`, `server/` |
| PWA | `mobile-pwa-launch-screen.tsx`, `service-worker-registrar.tsx`, `app/error.tsx` (a screen that can't load) | `public/sw.js`, `lib/pwa/` |

## CSS

`app/layout.tsx` imports only `app/lifeos.css`, the single stylesheet. `components/lifeos-style-classes.ts` maps old CSS-module names to plain class strings; it is not a stylesheet. Every class in the CSS must be rendered somewhere (`css-contract.test.ts`).

## Tests

Unit and contract tests sit next to their source (`*.test.ts(x)`). iPhone WebKit flows are in `apps/web/e2e/` and run against a local Worker build: app feel, tap targets, Dining, Gym, To Do, the To Do document, Upcoming and Tide. `device-link.e2e.ts` pairs two devices, checks their To Do document and preferences, then verifies that unlinking restores the original workspace.
