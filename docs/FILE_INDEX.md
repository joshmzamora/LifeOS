# Complete LifeOS file index

Generated inventory of repository files. Descriptions are maintained by humans and preserved by `npm run docs:index`. Use this for navigation, not as a replacement for reading source and scoped `AGENTS.md`.

**Coverage:** 539 files in 41 sections (including this index).

## Repository root

- `.editorconfig` — editorconfig project file.
- `.gitignore` — gitignore project file.
- `.node-version` — node version project file.
- `AGENTS.md` — Primary repository rules and AI coding-agent workflow.
- `CLAUDE.md` — Claude agent entrypoint importing root project instructions.
- `GEMINI.md` — Gemini agent entrypoint to shared project instructions.
- `LICENSE` — LICENSE project file.
- `README.md` — Project architecture, local commands, and manual deployment instructions.
- `package-lock.json` — package lock configuration or tooling metadata.
- `package.json` — package configuration or tooling metadata.
- `tsconfig.base.json` — tsconfig base configuration or tooling metadata.

## GitHub automation and agent config

- `.github/AGENTS.md` — Scoped coding-agent instructions for .github.
- `.github/PULL_REQUEST_TEMPLATE.md` — PR checklist for compatibility, docs maintenance, real test evidence and user-controlled deployment.
- `.github/copilot-instructions.md` — GitHub Copilot repository-wide agent instructions.
- `.github/instructions/state.instructions.md` — GitHub Copilot path-specific Worker/storage/shared package safety instructions.
- `.github/instructions/ui.instructions.md` — GitHub Copilot path-specific UI instructions.

## apps/web and tooling

- `apps/web/.env.example` — env example project file.
- `apps/web/AGENTS.md` — Scoped coding-agent instructions for apps/web.
- `apps/web/CLAUDE.md` — CLAUDE project file.
- `apps/web/cloudflare-env.d.ts` — cloudflare env d project file.
- `apps/web/custom-worker.ts` — Cloudflare Worker entrypoint for live To Do, public calendar feeds, and OpenNext.
- `apps/web/e2e/app-feel.e2e.ts` — iPhone WebKit app-feel checks: long-press selection, re-tap tab to top, More push/pop motion, launch images load.
- `apps/web/e2e/calendar.e2e.ts` — iPhone WebKit flows for My Calendar: create an event through review/save and reload; floating + only on calendar destinations.
- `apps/web/e2e/device-link.e2e.ts` — Exercises pairing, calendar and preference sync across devices, and restoration of the original workspace.
- `apps/web/e2e/dining.e2e.ts` — iPhone e2e: Dining menu shows with the status feed down and keeps same-day dishes when a refresh fails.
- `apps/web/e2e/fixtures.ts` — Playwright fixtures: stubs third-party campus feeds, unique titles, dock navigation and To Do sync helpers.
- `apps/web/e2e/gym.e2e.ts` — iPhone e2e: start a routine, log a set, finish with confirmation, find it in History after reload.
- `apps/web/e2e/performance.perf.ts` — Opt-in iPhone WebKit profiling (`npm run test:perf`): personal-state hydration request counts, launch/navigation timings, bounded virtualized To Do and Gym History at 1k–5k rows. Not run in CI.
- `apps/web/e2e/start-worker.mjs` — Builds (unless E2E_SKIP_BUILD=1) and starts the local Wrangler Worker with empty e2e state for Playwright.
- `apps/web/e2e/todo-document.e2e.ts` — iPhone editing, persistence, offline merge, and workspace isolation checks.
- `apps/web/e2e/todo.e2e.ts` — iPhone e2e: inline task add/complete/persist, offline queue sync to a second device, per-list drafts.
- `apps/web/e2e/touch-targets.e2e.ts` — iPhone WebKit 44x44px hit-area audit (hit-tested, not CSS strings) across the main phone screens, editors and an active workout.
- `apps/web/e2e/upcoming.e2e.ts` — iPhone WebKit flows for Upcoming with a stubbed feed: three For You recommendations, search, failed-feed retry.
- `apps/web/eslint.config.mjs` — eslint config project file.
- `apps/web/next-env.d.ts` — next env d project file.
- `apps/web/next.config.ts` — next config project file.
- `apps/web/open-next.config.ts` — open next config project file.
- `apps/web/package.json` — package configuration or tooling metadata.
- `apps/web/playwright.config.ts` — Playwright config: iPhone 15 WebKit project against the local Worker started by e2e/start-worker.mjs.
- `apps/web/playwright.perf.config.ts` — Playwright config for the opt-in `e2e/*.perf.ts` profiling specs; reuses the e2e Worker setup.
- `apps/web/scripts/generate-launch-images.mjs` — Regenerates iOS launch images and `src/app/apple-startup-images.ts` from the in-app splash, using a running local Worker.
- `apps/web/tsconfig.json` — tsconfig configuration or tooling metadata.
- `apps/web/vitest.config.mts` — vitest config mts project file.
- `apps/web/wrangler.jsonc` — Cloudflare Worker assets, Durable Object bindings, exports, and observability.

## apps/web/public

- `apps/web/public/_headers` — Static PWA asset (apps/web/public/_headers); review cache/manifest references.
- `apps/web/public/apple-touch-icon.png` — Static PWA asset (png); review cache/manifest references.
- `apps/web/public/icon-192.png` — Static PWA asset (png); review cache/manifest references.
- `apps/web/public/icon-512.png` — Static PWA asset (png); review cache/manifest references.
- `apps/web/public/icon-maskable-512.png` — Static PWA asset (png); review cache/manifest references.
- `apps/web/public/icon-maskable.svg` — Static PWA asset (svg); review cache/manifest references.
- `apps/web/public/icon.svg` — Static PWA asset (svg); review cache/manifest references.
- `apps/web/public/launch/launch-dark-375x667-2x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-dark-375x812-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-dark-390x844-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-dark-393x852-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-dark-402x874-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-dark-414x896-2x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-dark-414x896-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-dark-420x912-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-dark-428x926-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-dark-430x932-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-dark-440x956-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-light-375x667-2x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-light-375x812-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-light-390x844-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-light-393x852-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-light-402x874-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-light-414x896-2x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-light-414x896-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-light-420x912-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-light-428x926-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-light-430x932-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/launch/launch-light-440x956-3x.png` — iOS launch image for one iPhone size and theme; generated by `scripts/generate-launch-images.mjs`.
- `apps/web/public/sw.js` — App shell/static cache, offline fallback, and no push delivery.

## apps/web/src/app

- `apps/web/src/app/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/app.
- `apps/web/src/app/apple-startup-images.ts` — Generated list of iOS launch images and their device media queries, used by `layout.tsx` metadata.
- `apps/web/src/app/layout.tsx` — Root metadata, early theme/PWA mode, and canonical CSS import.
- `apps/web/src/app/lifeos.css` — Root stylesheet entrypoint; imports ordered application style layers.
- `apps/web/src/app/manifest.ts` — Installed PWA name, scope, appearance, and icons.
- `apps/web/src/app/page.tsx` — Application mount, bootstrap, gestures, and service worker registration.
- `apps/web/src/app/styles/components.css` — Shared component-family presentation layer.
- `apps/web/src/app/styles/desktop.css` — Desktop shell, calendar, and theme presentation layer.
- `apps/web/src/app/styles/foundation.css` — Foundation tokens, shared cross-view rules, and base presentation.
- `apps/web/src/app/styles/glass.css` — Phone-only iOS Liquid Glass material: glass tokens, ambient backdrop, floating dock, and glass presentation of To Do, Dining, Upcoming, More and Gym.
- `apps/web/src/app/styles/mobile.css` — Phone, installed-mobile, and tablet presentation layer.
- `apps/web/src/app/styles/product.css` — Late product/view-specific presentation and responsive rules.

## apps/web/src/app/api

- `apps/web/src/app/api/calendar-feed/route.ts` — API route for calendar feed; inspect forwarding/scope.
- `apps/web/src/app/api/calendar/availability/route.ts` — API route for calendar/availability; inspect forwarding/scope.
- `apps/web/src/app/api/change-sets/[id]/undo/route.ts` — API route for change sets/[id]/undo; inspect forwarding/scope.
- `apps/web/src/app/api/commands/proposals/route.ts` — API route for commands/proposals; inspect forwarding/scope.
- `apps/web/src/app/api/data/route.ts` — API route for data; inspect forwarding/scope.
- `apps/web/src/app/api/integrations/utd/campus-status/route.ts` — API route for integrations/utd/campus status; inspect forwarding/scope.
- `apps/web/src/app/api/integrations/utd/dining/menu/route.ts` — Server route for venue/date-specific UTD Dining menu data.
- `apps/web/src/app/api/integrations/utd/dining/route.ts` — Server route for UTD Dining live/status data independent of menus.
- `apps/web/src/app/api/integrations/utd/events/route.ts` — API route for integrations/utd/events; inspect forwarding/scope.
- `apps/web/src/app/api/integrations/utd/transit/route.ts` — API route for integrations/utd/transit; inspect forwarding/scope.
- `apps/web/src/app/api/outlook/ics/route.ts` — API route for outlook/ics; inspect forwarding/scope.
- `apps/web/src/app/api/personal-state/[namespace]/route.ts` — API route for personal state/[namespace]; inspect forwarding/scope.
- `apps/web/src/app/api/plan/route.ts` — API route for plan; inspect forwarding/scope.
- `apps/web/src/app/api/proposals/[id]/apply/route.ts` — API route for proposals/[id]/apply; inspect forwarding/scope.
- `apps/web/src/app/api/shared-suite/route.ts` — Validates suite profile routing and forwards GET/POST to the shared-suite Durable Object.
- `apps/web/src/app/api/shared-todos/route.ts` — Scoped API forwarding for shared To Do GET/POST requests.
- `apps/web/src/app/api/todo-document/route.ts` — Forward document requests to the active private workspace.
- `apps/web/src/app/api/upcoming/events/route.ts` — API route for upcoming/events; inspect forwarding/scope.

## apps/web/src/components

- `apps/web/src/components/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/components.
- `apps/web/src/components/add-item-sheet-defaults.test.ts` — Regression tests for add item sheet defaults.
- `apps/web/src/components/add-item-sheet.test.tsx` — Regression tests for add item sheet.
- `apps/web/src/components/add-item-sheet.tsx` — UI module: add item sheet; style in app/lifeos.css.
- `apps/web/src/components/appearance-controller.tsx` — UI module: appearance controller; style in app/lifeos.css.
- `apps/web/src/components/appearance-preference.tsx` — UI module: appearance preference; style in app/lifeos.css.
- `apps/web/src/components/appearance-quick-toggle.tsx` — UI module: appearance quick toggle; style in app/lifeos.css.
- `apps/web/src/components/calendar-desktop-experience-contract.test.ts` — Regression tests for calendar desktop experience contract.
- `apps/web/src/components/calendar-feed-settings.tsx` — UI module: calendar feed settings; style in app/lifeos.css.
- `apps/web/src/components/calendar-instant-load-contract.test.ts` — Regression tests for calendar instant load contract.
- `apps/web/src/components/calendar-kind-switcher.tsx` — UI module: calendar kind switcher; style in app/lifeos.css.
- `apps/web/src/components/calendar-profile-compare-restore.test.ts` — Regression tests for calendar profile compare restore.
- `apps/web/src/components/calendar-profile-compare.tsx` — UI module: calendar profile compare; style in app/lifeos.css.
- `apps/web/src/components/calendar-responsive-foundation-contract.test.ts` — Regression tests for calendar responsive foundation contract.
- `apps/web/src/components/calendar-visibility-controls.tsx` — UI module: calendar visibility controls; style in app/lifeos.css.
- `apps/web/src/components/chore-board.test.tsx` — ChoreBoard component regression tests for post-create filter visibility; owned by web UI.
- `apps/web/src/components/chore-board.tsx` — UI module: chore board; style in app/lifeos.css.
- `apps/web/src/components/chore-sections.tsx` — UI module: chore sections; style in app/lifeos.css.
- `apps/web/src/components/confirm-action-sheet.test.tsx` — Interaction regression tests for destructive confirmation keyboard isolation.
- `apps/web/src/components/confirm-action-sheet.tsx` — UI module: confirm action sheet; style in app/lifeos.css.
- `apps/web/src/components/css-ownership-contract.test.ts` — Regression tests for css ownership contract.
- `apps/web/src/components/desktop-gym-layout-contract.test.ts` — Regression tests for desktop gym layout contract.
- `apps/web/src/components/device-link-settings.tsx` — Creates and accepts device invitations in Settings and restores the original workspace.
- `apps/web/src/components/embedded-gym-surface.tsx` — UI module: embedded gym surface; style in app/lifeos.css.
- `apps/web/src/components/gym-active-exercise-card.tsx` — UI module: gym active exercise card; style in app/lifeos.css.
- `apps/web/src/components/gym-active-workout-view.tsx` — UI module: gym active workout view; style in app/lifeos.css.
- `apps/web/src/components/gym-app-polish-contract.test.ts` — Regression tests for gym app polish contract.
- `apps/web/src/components/gym-dashboard-views.tsx` — UI module: gym dashboard views; style in app/lifeos.css.
- `apps/web/src/components/gym-history-number-editing.test.tsx` — Interaction tests for editing Gym History numeric fields with mobile keyboards.
- `apps/web/src/components/gym-history-view.tsx` — UI module: gym history view; style in app/lifeos.css.
- `apps/web/src/components/gym-home-view.tsx` — UI module: gym home view; style in app/lifeos.css.
- `apps/web/src/components/gym-location-auto-find-disabled.test.ts` — Regression tests for gym location auto find disabled.
- `apps/web/src/components/gym-overlays.tsx` — UI module: gym overlays; style in app/lifeos.css.
- `apps/web/src/components/gym-plate-calculator.test.tsx` — Interaction tests for fractional plate weights and mobile keyboard editing in Gym.
- `apps/web/src/components/gym-progress-view.tsx` — UI module: gym progress view; style in app/lifeos.css.
- `apps/web/src/components/gym-routine-target-editing.test.tsx` — Interaction tests for editing Gym routine sets and rep targets on mobile.
- `apps/web/src/components/gym-routines-view.tsx` — UI module: gym routines view; style in app/lifeos.css.
- `apps/web/src/components/gym-surface.tsx` — UI module: gym surface; style in app/lifeos.css.
- `apps/web/src/components/ios-install-prompt.test.tsx` — Regression tests for ios install prompt.
- `apps/web/src/components/ios-install-prompt.tsx` — UI module: ios install prompt; style in app/lifeos.css.
- `apps/web/src/components/item-details-form.tsx` — UI module: item details form; style in app/lifeos.css.
- `apps/web/src/components/item-proposal-review.tsx` — UI module: item proposal review; style in app/lifeos.css.
- `apps/web/src/components/lifeos-app-task-detail.test.tsx` — Regression tests for lifeos app task detail.
- `apps/web/src/components/lifeos-app.tsx` — Global shell, stores, editor sheets, and screen composition.
- `apps/web/src/components/lifeos-haptics.tsx` — Delegated touch-feedback controller for lazy views and portals.
- `apps/web/src/components/lifeos-more-view.tsx` — UI module: lifeos more view; style in app/lifeos.css.
- `apps/web/src/components/lifeos-navigation-shell.test.tsx` — Regression tests for lifeos navigation shell.
- `apps/web/src/components/lifeos-navigation-shell.tsx` — Desktop sidebar, mobile dock, Calendar-only floating create button.
- `apps/web/src/components/lifeos-style-classes.ts` — UI module: lifeos style classes; style in app/lifeos.css.
- `apps/web/src/components/lifeos-workspace-views.test.tsx` — Retained lazy To Do navigation regression tests for Track intent delivery and cancellation.
- `apps/web/src/components/lifeos-workspace-views.tsx` — Retained React Activity screens and on-demand imports.
- `apps/web/src/components/mobile-calendar-compare-accessibility-contract.test.ts` — Regression tests for mobile calendar compare accessibility contract.
- `apps/web/src/components/mobile-calendar-gestures.tsx` — Mobile Calendar gesture coordination and native touch behavior.
- `apps/web/src/components/mobile-calendar-next-up.tsx` — UI module: mobile calendar next up; style in app/lifeos.css.
- `apps/web/src/components/mobile-calendar-polish.test.ts` — Regression tests for mobile calendar polish.
- `apps/web/src/components/mobile-calendar-profile-compare.tsx` — UI module: mobile calendar profile compare; style in app/lifeos.css.
- `apps/web/src/components/mobile-calendar-refresh.test.ts` — Regression tests for mobile calendar refresh.
- `apps/web/src/components/mobile-calendar-week-boundary.test.tsx` — Verifies mobile week-edge swipes wait for the newly rendered week before selecting a day.
- `apps/web/src/components/mobile-connection-banner-contract.test.ts` — Regression tests for mobile connection banner contract.
- `apps/web/src/components/mobile-gym-accessibility-contract.test.ts` — Regression tests for mobile gym accessibility contract.
- `apps/web/src/components/mobile-nav-safe-area-contract.test.ts` — Regression tests for mobile nav safe area contract.
- `apps/web/src/components/mobile-profiles-accessibility.test.ts` — Regression tests for mobile profiles accessibility.
- `apps/web/src/components/mobile-profiles-surface.tsx` — UI module: mobile profiles surface; style in app/lifeos.css.
- `apps/web/src/components/mobile-pwa-launch-screen.test.tsx` — Regression tests for mobile pwa launch screen.
- `apps/web/src/components/mobile-pwa-launch-screen.tsx` — Standalone-only branded startup with readiness and fallback.
- `apps/web/src/components/mobile-todo-accessibility.test.ts` — Regression tests for mobile todo accessibility.
- `apps/web/src/components/modal-sheet.tsx` — UI module: modal sheet; style in app/lifeos.css.
- `apps/web/src/components/more-navigation-contract.test.ts` — Regression tests for more navigation contract.
- `apps/web/src/components/native-app-chrome.tsx` — Mount visual-viewport and installed PWA native chrome runtime.
- `apps/web/src/components/native-current-navigation-contract.test.ts` — Regression tests for native current navigation contract.
- `apps/web/src/components/native-sheet-gestures.test.tsx` — Mobile sheet gesture regression tests for pointer ownership, interrupted animations, cleanup, and reduced motion.
- `apps/web/src/components/native-sheet-gestures.tsx` — UI module: native sheet gestures; style in app/lifeos.css.
- `apps/web/src/components/navigation-instant-density.test.ts` — Instant scroll restoration and idle screen prewarming regression checks.
- `apps/web/src/components/navigation.test.tsx` — Regression tests for navigation.
- `apps/web/src/components/navigation.tsx` — Canonical visible navigation IDs and interactions.
- `apps/web/src/components/outlook-ics-import.tsx` — UI module: outlook ics import; style in app/lifeos.css.
- `apps/web/src/components/personal-profile-bootstrap.test.tsx` — Regression tests for authoritative profile seeding, retries, completion markers and cross-tab locking.
- `apps/web/src/components/personal-profile-bootstrap.tsx` — UI module: personal profile bootstrap; style in app/lifeos.css.
- `apps/web/src/components/responsive-layout-integrity-contract.test.ts` — Regression tests for responsive layout integrity contract.
- `apps/web/src/components/roommates-top-level-contract.test.ts` — Regression tests for roommates top level contract.
- `apps/web/src/components/roommates-view.tsx` — UI module: roommates view; style in app/lifeos.css.
- `apps/web/src/components/routine-details-form.tsx` — UI module: routine details form; style in app/lifeos.css.
- `apps/web/src/components/routine-proposal-review.tsx` — UI module: routine proposal review; style in app/lifeos.css.
- `apps/web/src/components/routine-sheet.tsx` — UI module: routine sheet; style in app/lifeos.css.
- `apps/web/src/components/service-worker-registrar.test.ts` — Regression tests for service worker registrar.
- `apps/web/src/components/service-worker-registrar.tsx` — PWA service-worker registration and legacy push retirement.
- `apps/web/src/components/settings-routines.test.tsx` — Regression tests for settings routines.
- `apps/web/src/components/settings-view.tsx` — UI module: settings view; style in app/lifeos.css.
- `apps/web/src/components/simple-todo-task-document.tsx` — UI module: simple todo task document; style in app/lifeos.css.
- `apps/web/src/components/simple-todo-task-list-date.test.tsx` — Mounted and retained To Do due-label rollover, DST, and shared midnight subscription tests.
- `apps/web/src/components/simple-todo-task-list.tsx` — Editable task rows, checkboxes, drag support, task details.
- `apps/web/src/components/simple-todo-view.test.tsx` — Regression tests for simple todo view.
- `apps/web/src/components/simple-todo-view.tsx` — To Do UI, flat mobile menu, composer connection, Completed state.
- `apps/web/src/components/suite-chores-board.tsx` — Shared suite board UI: rotation instances, leaderboard, badges, quests and XP reward moments.
- `apps/web/src/components/todo-document-editor.tsx` — Writing page, document menus, formatting toolbar, and heading outline.
- `apps/web/src/components/todo-document-tools.tsx` — Find and replace, links, menu interactions, and file exports.
- `apps/web/src/components/todo-task-actions.test.tsx` — Regression tests for todo task actions.
- `apps/web/src/components/todo-task-actions.tsx` — UI module: todo task actions; style in app/lifeos.css.
- `apps/web/src/components/todo-task-composer.test.tsx` — Regression tests for todo task composer.
- `apps/web/src/components/todo-task-composer.tsx` — One per-list draft-preserving, multiline add-task composer.
- `apps/web/src/components/todo-workspace.tsx` — To Do navigation between the document, scheduled lists, and Track.
- `apps/web/src/components/tracker-dashboard-controls.tsx` — UI module: tracker dashboard controls; style in app/lifeos.css.
- `apps/web/src/components/tracker-dashboard-sections.tsx` — UI module: tracker dashboard sections; style in app/lifeos.css.
- `apps/web/src/components/tracker-dashboard-v2.test.ts` — Regression tests for tracker dashboard v2.
- `apps/web/src/components/tracker-dashboard-v2.tsx` — UI module: tracker dashboard v2; style in app/lifeos.css.
- `apps/web/src/components/tracker-study-panel.tsx` — UI module: tracker study panel; style in app/lifeos.css.
- `apps/web/src/components/unified-lifeos-shell.test.ts` — Regression tests for unified lifeos shell.
- `apps/web/src/components/upcoming-agenda.tsx` — UI module: upcoming agenda; style in app/lifeos.css.
- `apps/web/src/components/upcoming-availability-recovery.test.tsx` — Upcoming Calendar UI regression test for visible retry recovery across For You, Week, and Agenda, including the mobile-hidden summary boundary.
- `apps/web/src/components/upcoming-calendar-mode-types.ts` — UI module: upcoming calendar mode types; style in app/lifeos.css.
- `apps/web/src/components/upcoming-calendar-sheets.tsx` — UI module: upcoming calendar sheets; style in app/lifeos.css.
- `apps/web/src/components/upcoming-calendar-view.tsx` — UI module: upcoming calendar view; style in app/lifeos.css.
- `apps/web/src/components/upcoming-for-you.tsx` — UI module: upcoming for you; style in app/lifeos.css.
- `apps/web/src/components/upcoming-ongoing.tsx` — Upcoming "Ongoing" list for term-long event spans, shared by For You and Agenda.
- `apps/web/src/components/upcoming-view.test.ts` — Regression tests for upcoming view.
- `apps/web/src/components/upcoming-view.tsx` — Upcoming event discovery screen; events remain suggestions until explicitly added.
- `apps/web/src/components/upcoming-week-grid.test.tsx` — Regression tests for Upcoming week day focusing and accessible date/event labels.
- `apps/web/src/components/upcoming-week-grid.tsx` — UI module: upcoming week grid; style in app/lifeos.css.
- `apps/web/src/components/use-managed-modal-keyboard.test.tsx` — Web accessibility regression for modal focus transfer, Tab wrapping, Escape and opener restoration.
- `apps/web/src/components/use-managed-modal-keyboard.ts` — Web UI keyboard/focus owner for the non-native event editor and Calendar comparison modal.
- `apps/web/src/components/utd-campus-loading.tsx` — UI module: utd campus loading; style in app/lifeos.css.
- `apps/web/src/components/utd-campus-panel.tsx` — Independent UTD source loading, campus and dining composition.
- `apps/web/src/components/utd-campus-refresh.test.tsx` — Regression tests for hidden-tab polling, cache-aware resume, and campus refresh cleanup.
- `apps/web/src/components/utd-campus-types.ts` — UI module: utd campus types; style in app/lifeos.css.
- `apps/web/src/components/utd-dining-fast.test.ts` — Regression tests for utd dining fast.
- `apps/web/src/components/utd-dining-panel.test.tsx` — Dining Hall West interaction regressions for meal selection, day rollover, retries, and cached menu recovery.
- `apps/web/src/components/utd-dining-panel.tsx` — Dining menu cached first paint, background refresh, station ordering.
- `apps/web/src/components/utd-gym-panel.tsx` — UTD Gym presentation and entry to embedded workout surface.
- `apps/web/src/components/utd-hours-panel.tsx` — UTD Hours UI with facility/day lookup and fallback states.
- `apps/web/src/components/utd-hub.test.ts` — Regression tests for utd hub.
- `apps/web/src/components/utd-hub.tsx` — UTD tabs, default Dining selection, retained tab state.
- `apps/web/src/components/utd-scroll-restoration.test.tsx` — Runtime regression tests for scroll callbacks after rapid UTD navigation and unmount.
- `apps/web/src/components/week-calendar-rails.tsx` — UI module: week calendar rails; style in app/lifeos.css.
- `apps/web/src/components/week-calendar-task-sync.test.tsx` — Regression tests for week calendar task sync.
- `apps/web/src/components/week-calendar-timeline.tsx` — UI module: week calendar timeline; style in app/lifeos.css.
- `apps/web/src/components/week-day-agenda.tsx` — UI module: week day agenda; style in app/lifeos.css.
- `apps/web/src/components/week-discovery-panel.tsx` — UI module: week discovery panel; style in app/lifeos.css.
- `apps/web/src/components/week-month-view.tsx` — UI module: week month view; style in app/lifeos.css.
- `apps/web/src/components/week-preview-sheets.tsx` — UI module: week preview sheets; style in app/lifeos.css.
- `apps/web/src/components/week-task-panel.tsx` — UI module: week task panel; style in app/lifeos.css.
- `apps/web/src/components/week-view-toolbar.tsx` — UI module: week view toolbar; style in app/lifeos.css.
- `apps/web/src/components/week-view.tsx` — Calendar Week surface, day selection, event changes and related sections.
- `apps/web/src/components/week-workload-view.tsx` — UI module: week workload view; style in app/lifeos.css.
- `apps/web/src/components/workspace-personal-state-sync.contract.test.ts` — Regression tests for workspace personal state sync contract.
- `apps/web/src/components/workspace-personal-state-sync.tsx` — UI module: workspace personal state sync; style in app/lifeos.css.

## apps/web/src/lib/AGENTS.md

- `apps/web/src/lib/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/lib.

## apps/web/src/lib/academics

- `apps/web/src/lib/academics/academic-record.test.ts` — Regression tests for academic record.
- `apps/web/src/lib/academics/academic-record.ts` — Reusable academics module: academic record.
- `apps/web/src/lib/academics/academic-workspace.test.ts` — Regression tests for academic workspace.
- `apps/web/src/lib/academics/academic-workspace.ts` — Reusable academics module: academic workspace.
- `apps/web/src/lib/academics/course-model.ts` — Reusable academics module: course model.

## apps/web/src/lib/calendar-compare-layout.test.ts

- `apps/web/src/lib/calendar-compare-layout.test.ts` — Regression tests for calendar compare layout.

## apps/web/src/lib/calendar-compare-layout.ts

- `apps/web/src/lib/calendar-compare-layout.ts` — Reusable calendar-compare-layout.ts module: calendar compare layout.

## apps/web/src/lib/commands

- `apps/web/src/lib/commands/life-change-client.test.ts` — Regression tests for life change client.
- `apps/web/src/lib/commands/life-change-client.ts` — Reusable commands module: life change client.

## apps/web/src/lib/dates

- `apps/web/src/lib/dates/__tests__/calendar.test.ts` — Regression tests for calendar.
- `apps/web/src/lib/dates/calendar-preferences.test.ts` — Regression tests for calendar preferences.
- `apps/web/src/lib/dates/calendar.ts` — Reusable dates module: calendar.
- `apps/web/src/lib/dates/display-date.test.ts` — Regression tests for display date.
- `apps/web/src/lib/dates/display-date.ts` — Reusable dates module: display date.
- `apps/web/src/lib/dates/use-local-day.ts` — Shared local-midnight subscription for Today and overdue labels with Activity resume and focus handling.

## apps/web/src/lib/gym

- `apps/web/src/lib/gym/gym-cardio.test.ts` — Regression tests for gym cardio.
- `apps/web/src/lib/gym/gym-history-repeat.test.ts` — Regression tests for repeating saved Gym workouts without relying on edited routines.
- `apps/web/src/lib/gym/gym-intelligence.test.ts` — Regression tests for gym intelligence.
- `apps/web/src/lib/gym/gym-intelligence.ts` — Reusable gym module: gym intelligence.
- `apps/web/src/lib/gym/gym-model.ts` — Reusable gym module: gym model.
- `apps/web/src/lib/gym/gym-native-preferences.ts` — Reusable gym module: gym native preferences.
- `apps/web/src/lib/gym/gym-open-request.test.ts` — Regression checks for Gym start/resume requests dispatched before the workout UI mounts.
- `apps/web/src/lib/gym/gym-open-request.ts` — Holds the pending Gym open/routine intent across on-demand component loading.
- `apps/web/src/lib/gym/gym-surface-helpers.test.ts` — Regression tests for gym surface helpers.
- `apps/web/src/lib/gym/gym-surface-helpers.ts` — Reusable gym module: gym surface helpers.
- `apps/web/src/lib/gym/joel-program.test.ts` — Regression tests for Joel’s shareable three-day workout program and isolated copies.
- `apps/web/src/lib/gym/rec-center-west-program.test.ts` — Regression tests for Rec Center West templates, RCW-only equipment and fresh-ID copies.
- `apps/web/src/lib/gym/rec-center-west-program.ts` — Published Rec Center West routine templates and facility details for copyable dumbbell/cardio/court workouts.
- `apps/web/src/lib/gym/use-gym-runtime.test.tsx` — Regression tests for stale, disabled, and current Gym geolocation auto-open callbacks.
- `apps/web/src/lib/gym/use-gym-runtime.ts` — Reusable gym module: use gym runtime.

## apps/web/src/lib/haptics.test.ts

- `apps/web/src/lib/haptics.test.ts` — Regression tests for touch feedback and gesture filtering.

## apps/web/src/lib/haptics.ts

- `apps/web/src/lib/haptics.ts` — Device-local vibration preference, feedback patterns, and gesture classification.

## apps/web/src/lib/hooks

- `apps/web/src/lib/hooks/use-app-navigation.test.ts` — Regression tests for use app navigation.
- `apps/web/src/lib/hooks/use-app-navigation.ts` — History, URL, tab restoration, and scroll state.
- `apps/web/src/lib/hooks/use-calendar-profile-compare.test.tsx` — Browser-state hook regression: stale comparison data cannot appear during pending date changes.
- `apps/web/src/lib/hooks/use-calendar-profile-compare.ts` — Reusable hooks module: use calendar profile compare.
- `apps/web/src/lib/hooks/use-lifeos-calendar-session.ts` — Reusable hooks module: use lifeos calendar session.
- `apps/web/src/lib/hooks/use-lifeos-editors.ts` — Reusable hooks module: use lifeos editors.
- `apps/web/src/lib/hooks/use-lifeos-store-offline-reads.test.tsx` — Regression tests for coalescing concurrent offline mutation reads and observing new edits on subsequent refreshes.
- `apps/web/src/lib/hooks/use-lifeos-store-queue-concurrency.test.tsx` — Verifies durable offline writes invalidate overlapping stale queue reads without losing pending mutations.
- `apps/web/src/lib/hooks/use-lifeos-store-sync-contract.test.ts` — Regression tests for use lifeos store sync contract.
- `apps/web/src/lib/hooks/use-lifeos-store.ts` — Entity snapshot, cache, offline mutation and sync orchestration.
- `apps/web/src/lib/hooks/use-mobile-profiles-surface.ts` — Reusable hooks module: use mobile profiles surface.
- `apps/web/src/lib/hooks/use-shared-suite.ts` — Shared-suite live sync: optimistic queue, snapshot cache, WebSocket updates and 60-second reconciliation.
- `apps/web/src/lib/hooks/use-shared-todos.ssr.test.tsx` — Regression tests for use shared todos ssr.
- `apps/web/src/lib/hooks/use-shared-todos.ts` — To Do live updates, per-profile queue and local optimistic state.

## apps/web/src/lib/integrations

- `apps/web/src/lib/integrations/calendar-feed/ics-import.test.ts` — Regression tests for ics import.
- `apps/web/src/lib/integrations/calendar-feed/ics-import.ts` — Reusable integrations module: ics import.
- `apps/web/src/lib/integrations/calendar-feed/ics.test.ts` — Regression tests for ics.
- `apps/web/src/lib/integrations/calendar-feed/ics.ts` — Reusable integrations module: ics.
- `apps/web/src/lib/integrations/outlook/README.md` — Explanatory reference for apps/web/src/lib/integrations/outlook.
- `apps/web/src/lib/integrations/outlook/outlook-calendar-access.test.ts` — Regression tests for outlook calendar access.
- `apps/web/src/lib/integrations/outlook/outlook-calendar-access.ts` — Reusable integrations module: outlook calendar access.
- `apps/web/src/lib/integrations/utd/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/lib/integrations/utd.
- `apps/web/src/lib/integrations/utd/README.md` — Explanatory reference for apps/web/src/lib/integrations/utd.
- `apps/web/src/lib/integrations/utd/acm.test.ts` — Regression tests for acm.
- `apps/web/src/lib/integrations/utd/acm.ts` — Reusable integrations module: acm.
- `apps/web/src/lib/integrations/utd/campus-presentation.ts` — Reusable integrations module: campus presentation.
- `apps/web/src/lib/integrations/utd/campus-status.test.ts` — Regression tests for campus status.
- `apps/web/src/lib/integrations/utd/campus-status.ts` — Reusable integrations module: campus status.
- `apps/web/src/lib/integrations/utd/client-view-cache.test.ts` — Regression tests for client view cache.
- `apps/web/src/lib/integrations/utd/client-view-cache.ts` — Daily-keyed UTD Dining and other campus snapshot caches.
- `apps/web/src/lib/integrations/utd/clubs.test.ts` — Regression tests for clubs.
- `apps/web/src/lib/integrations/utd/clubs.ts` — Reusable integrations module: clubs.
- `apps/web/src/lib/integrations/utd/dining-status.test.ts` — Regression tests for dining status.
- `apps/web/src/lib/integrations/utd/dining-status.ts` — Reusable integrations module: dining status.
- `apps/web/src/lib/integrations/utd/dining.test.ts` — Regression tests for dining.
- `apps/web/src/lib/integrations/utd/dining.ts` — Reusable integrations module: dining.
- `apps/web/src/lib/integrations/utd/localist.test.ts` — Regression tests for localist.
- `apps/web/src/lib/integrations/utd/localist.ts` — Reusable integrations module: localist.
- `apps/web/src/lib/integrations/utd/place-search.test.ts` — Regression tests for place search.
- `apps/web/src/lib/integrations/utd/place-search.ts` — Reusable integrations module: place search.
- `apps/web/src/lib/integrations/utd/registry.test.ts` — Regression tests for registry.
- `apps/web/src/lib/integrations/utd/registry.ts` — Reusable integrations module: registry.
- `apps/web/src/lib/integrations/utd/sidearm.test.ts` — Regression tests for sidearm.
- `apps/web/src/lib/integrations/utd/sidearm.ts` — Reusable integrations module: sidearm.
- `apps/web/src/lib/integrations/utd/specialty-pages.test.ts` — Regression tests for specialty pages.
- `apps/web/src/lib/integrations/utd/specialty-pages.ts` — Reusable integrations module: specialty pages.
- `apps/web/src/lib/integrations/utd/transit.test.ts` — Regression tests for transit.
- `apps/web/src/lib/integrations/utd/transit.ts` — Reusable integrations module: transit.
- `apps/web/src/lib/integrations/utd/upcoming-radar.test.ts` — Regression tests for upcoming radar.
- `apps/web/src/lib/integrations/utd/upcoming-radar.ts` — Reusable integrations module: upcoming radar.
- `apps/web/src/lib/integrations/utd/upcoming-sources.test.ts` — Regression tests for upcoming sources.
- `apps/web/src/lib/integrations/utd/upcoming-sources.ts` — Reusable integrations module: upcoming sources.

## apps/web/src/lib/items

- `apps/web/src/lib/items/item-form-defaults.ts` — Reusable items module: item form defaults.
- `apps/web/src/lib/items/item-operations.test.ts` — Regression tests for item operations.
- `apps/web/src/lib/items/item-operations.ts` — Reusable items module: item operations.

## apps/web/src/lib/navigation

- `apps/web/src/lib/navigation/view-preload.ts` — Idle and intent preloading of secondary view JavaScript.

## apps/web/src/lib/offline

- `apps/web/src/lib/offline/offline-mutation-events.ts` — Reusable offline module: offline mutation events.
- `apps/web/src/lib/offline/offline-mutation-queue.test.ts` — Regression tests for offline mutation queue.
- `apps/web/src/lib/offline/offline-mutation-queue.ts` — Reusable offline module: offline mutation queue.
- `apps/web/src/lib/offline/offline-mutation-rollback.test.ts` — Regression tests for offline mutation rollback.
- `apps/web/src/lib/offline/offline-mutation-rollback.ts` — Reusable offline module: offline mutation rollback.

## apps/web/src/lib/personalization

- `apps/web/src/lib/personalization/arav-profile.ts` — Reusable personalization module: arav profile.
- `apps/web/src/lib/personalization/calendar-compare-preferences.ts` — Reusable personalization module: calendar compare preferences.
- `apps/web/src/lib/personalization/joel-profile.ts` — Reusable personalization module: joel profile.
- `apps/web/src/lib/personalization/josh-courses.ts` — Reusable personalization module: josh courses.
- `apps/web/src/lib/personalization/josh-fall-2026-schedule.ts` — Reusable personalization module: josh fall 2026 schedule.
- `apps/web/src/lib/personalization/josh-profile.ts` — Reusable personalization module: josh profile.
- `apps/web/src/lib/personalization/personal-profile.test.ts` — Regression tests for personal profile.
- `apps/web/src/lib/personalization/personal-profile.ts` — Reusable personalization module: personal profile.
- `apps/web/src/lib/personalization/profile-access.test.ts` — Regression tests for the Joel/Arav basic-profile route guard and profile resolution.
- `apps/web/src/lib/personalization/profile-access.ts` — Pure basic-profile policy: which profiles are restricted and how disallowed views redirect.
- `apps/web/src/lib/personalization/profile-courses.ts` — Reusable personalization module: profile courses.
- `apps/web/src/lib/personalization/profile-personal-state.test.ts` — Regression tests for profile personal state.

## apps/web/src/lib/planning

- `apps/web/src/lib/planning/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/lib/planning.
- `apps/web/src/lib/planning/calendar-availability.test.ts` — Regression tests for calendar availability.
- `apps/web/src/lib/planning/calendar-availability.ts` — Reusable planning module: calendar availability.
- `apps/web/src/lib/planning/calendar-profile-compare-data.ts` — Reusable planning module: calendar profile compare data.
- `apps/web/src/lib/planning/plan-preview-client.test.ts` — Regression tests for plan preview client.
- `apps/web/src/lib/planning/plan-preview-client.ts` — Reusable planning module: plan preview client.
- `apps/web/src/lib/planning/plan-preview-preferences.test.ts` — Regression tests for plan preview preferences.
- `apps/web/src/lib/planning/planning-basics.test.ts` — Regression tests for planning basics.
- `apps/web/src/lib/planning/time-zone.ts` — Reusable planning module: time zone.
- `apps/web/src/lib/planning/transition-time.test.ts` — Regression tests for transition time.
- `apps/web/src/lib/planning/transition-time.ts` — Reusable planning module: transition time.
- `apps/web/src/lib/planning/upcoming-calendar-data.ts` — Reusable planning module: upcoming calendar data.
- `apps/web/src/lib/planning/upcoming-calendar-layout.test.ts` — Regression tests for upcoming calendar layout.
- `apps/web/src/lib/planning/upcoming-calendar-layout.ts` — Reusable planning module: upcoming calendar layout.
- `apps/web/src/lib/planning/upcoming-calendar-preferences.ts` — Reusable planning module: upcoming calendar preferences.
- `apps/web/src/lib/planning/upcoming-calendar-presentation.test.ts` — Regression tests for upcoming calendar presentation.
- `apps/web/src/lib/planning/upcoming-calendar-presentation.ts` — Reusable planning module: upcoming calendar presentation.
- `apps/web/src/lib/planning/use-upcoming-calendar-data.test.tsx` — React regression tests for overlapping Upcoming loads, retained full listings, and optional-source failures.
- `apps/web/src/lib/planning/use-upcoming-calendar-data.ts` — Reusable planning module: use upcoming calendar data.
- `apps/web/src/lib/planning/use-week-upcoming-overlay.ts` — Reusable planning module: use week upcoming overlay.
- `apps/web/src/lib/planning/use-week-view-environment.ts` — Reusable planning module: use week view environment.
- `apps/web/src/lib/planning/week-calendar-layout.test.ts` — Regression tests for week calendar layout.
- `apps/web/src/lib/planning/week-calendar-layout.ts` — Reusable planning module: week calendar layout.
- `apps/web/src/lib/planning/week-load.ts` — Reusable planning module: week load.
- `apps/web/src/lib/planning/week-mode.ts` — Reusable planning module: week mode.
- `apps/web/src/lib/planning/week-view-data.ts` — Reusable planning module: week view data.
- `apps/web/src/lib/planning/week-view-derived-data.ts` — Reusable planning module: week view derived data.
- `apps/web/src/lib/planning/week-view-month-projection.test.tsx` — Regression tests for deferred 42-day Month projection and calendar data correctness.
- `apps/web/src/lib/planning/week-view-preferences.ts` — Reusable planning module: week view preferences.
- `apps/web/src/lib/planning/week-view-presentation.ts` — Reusable planning module: week view presentation.

## apps/web/src/lib/preferences

- `apps/web/src/lib/preferences/appearance-theme-color-contract.test.ts` — Regression tests for appearance theme color contract.
- `apps/web/src/lib/preferences/appearance.ts` — Reusable preferences module: appearance.
- `apps/web/src/lib/preferences/personal-state-events.ts` — Reusable preferences module: personal state events.
- `apps/web/src/lib/preferences/preferences.test.ts` — Regression tests for preferences.
- `apps/web/src/lib/preferences/preferences.ts` — Reusable preferences module: preferences.
- `apps/web/src/lib/preferences/solar-appearance.test.ts` — Seasonal automatic-theme regression checks.
- `apps/web/src/lib/preferences/solar-appearance.ts` — Dallas sunrise/sunset calculation shared with bootstrap.
- `apps/web/src/lib/preferences/use-lifeos-preferences.ts` — Reusable preferences module: use lifeos preferences.
- `apps/web/src/lib/preferences/use-optional-sections.ts` — Reusable preferences module: use optional sections.

## apps/web/src/lib/pwa

- `apps/web/src/lib/pwa/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/lib/pwa.
- `apps/web/src/lib/pwa/editor-recovery.test.ts` — Regression tests for editor recovery.
- `apps/web/src/lib/pwa/editor-recovery.ts` — Reusable pwa module: editor recovery.
- `apps/web/src/lib/pwa/ios-install.test.ts` — Regression tests for ios install.
- `apps/web/src/lib/pwa/ios-install.ts` — Reusable pwa module: ios install.
- `apps/web/src/lib/pwa/native-app-chrome-active-view.test.ts` — Selects visible React Activity page for installed-app edge-back gesture animation.
- `apps/web/src/lib/pwa/native-app-chrome-gestures.ts` — Reusable pwa module: native app chrome gestures.
- `apps/web/src/lib/pwa/native-app-chrome-runtime.ts` — Installed app keyboard, viewport and native gesture lifecycle.
- `apps/web/src/lib/pwa/native-touch-gestures.test.ts` — Regression tests for native touch gestures.
- `apps/web/src/lib/pwa/native-touch-gestures.ts` — Reusable pwa module: native touch gestures.
- `apps/web/src/lib/pwa/service-worker-contract.test.ts` — Regression tests for service worker contract.

## apps/web/src/lib/routines

- `apps/web/src/lib/routines/routine-operations.test.ts` — Regression tests for routine operations.
- `apps/web/src/lib/routines/routine-operations.ts` — Reusable routines module: routine operations.

## apps/web/src/lib/storage

- `apps/web/src/lib/storage/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/lib/storage.
- `apps/web/src/lib/storage/device-link-code.ts` — Validates typed pairing codes and invitations opened from a URL fragment.
- `apps/web/src/lib/storage/indexed-db-snapshot-cache.ts` — Offline entity snapshots and mutation cache backed by IndexedDB.
- `apps/web/src/lib/storage/personal-state-client.ts` — Reusable storage module: personal state client.
- `apps/web/src/lib/storage/personal-state-workspace-scope-contract.test.ts` — Regression tests for personal state workspace scope contract.
- `apps/web/src/lib/storage/profile-storage.test.ts` — Regression tests for profile storage.
- `apps/web/src/lib/storage/profile-storage.ts` — Profile-scoped browser storage API and compatibility prefixes.
- `apps/web/src/lib/storage/profile-todos-routing.test.ts` — Regression tests for profile todos routing.
- `apps/web/src/lib/storage/profile-todos-routing.ts` — Validate shared-To-Do profile/workspace routing headers and allowed profile IDs.
- `apps/web/src/lib/storage/profile-workspace-bridge.ts` — Reusable storage module: profile workspace bridge.
- `apps/web/src/lib/storage/shared-suite-live.ts` — WebSocket live updates for shared-suite snapshots with reconnect and heartbeat recovery.
- `apps/web/src/lib/storage/shared-suite.test.ts` — Regression tests for shared-suite operation parsing, projection, idempotency and routing.
- `apps/web/src/lib/storage/shared-suite.ts` — Validated shared-suite operations, deterministic projection, queue storage and fixed suite routing.
- `apps/web/src/lib/storage/shared-todo-references.test.ts` — Verifies unchanged shared tasks retain identity while same-timestamp edits, additions, deletions and incoming order remain correct.
- `apps/web/src/lib/storage/shared-todos-live.test.ts` — Regression tests for shared todos live.
- `apps/web/src/lib/storage/shared-todos-live.ts` — Reusable storage module: shared todos live.
- `apps/web/src/lib/storage/shared-todos.ts` — Validate and project shared To Do operations onto task snapshots.
- `apps/web/src/lib/storage/use-workspace-personal-state-sync.test.tsx` — Deterministic concurrency regressions for hydration, foreground triggers, retries, pending writes, reconnect ordering and unmount cleanup.
- `apps/web/src/lib/storage/use-workspace-personal-state-sync.ts` — Reusable storage module: use workspace personal state sync.
- `apps/web/src/lib/storage/worker-repository.test.ts` — Regression tests for worker repository.
- `apps/web/src/lib/storage/worker-repository.ts` — Reusable storage module: worker repository.
- `apps/web/src/lib/storage/workspace-identity.ts` — Workspace identifier and header validation contract.
- `apps/web/src/lib/storage/workspace.test.ts` — Regression tests for workspace.
- `apps/web/src/lib/storage/workspace.ts` — Resolve and persist profile-specific workspace ID and bridge cookie.

## apps/web/src/lib/suite

- `apps/web/src/lib/suite/gamification.test.ts` — Regression tests for levels, weekly streaks, badges, quests, leaderboard and gym XP.
- `apps/web/src/lib/suite/gamification.ts` — Pure suite gamification derivations: levels, badges, forgiving weekly streaks, quests, leaderboard and gym XP.
- `apps/web/src/lib/suite/post-xp.test.ts` — Regression tests for queue-first suite XP operations and corrupt-queue handling.
- `apps/web/src/lib/suite/post-xp.ts` — Queue-first posting and flushing of suite XP events from Gym finishes, reversals and restores.
- `apps/web/src/lib/suite/suite-model.test.ts` — Regression tests for suite templates, deterministic rotation fairness and period windows.
- `apps/web/src/lib/suite/suite-model.ts` — Suite chore templates and the deterministic three-person rotation over weekly/monthly periods.

## apps/web/src/lib/todos

- `apps/web/src/lib/todos/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/lib/todos.
- `apps/web/src/lib/todos/README.md` — To Do model, composer, optimistic queue, migration and UI ownership flow.
- `apps/web/src/lib/todos/chore-model.ts` — Reusable todos module: chore model.
- `apps/web/src/lib/todos/complete-recurring-chore.test.ts` — Regression tests for complete recurring chore.
- `apps/web/src/lib/todos/complete-recurring-chore.ts` — Reusable todos module: complete recurring chore.
- `apps/web/src/lib/todos/simple-todo-model.test.ts` — Regression tests for simple todo model.
- `apps/web/src/lib/todos/simple-todo-model.ts` — Task list markers, ordering, due dates, and classification.
- `apps/web/src/lib/todos/simple-todo-persistence.test.ts` — Regression tests for simple todo persistence.
- `apps/web/src/lib/todos/simple-todo-persistence.ts` — Reusable todos module: simple todo persistence.
- `apps/web/src/lib/todos/todo-document-import.ts` — One-time, atomic import of scheduled task text into private rich documents.
- `apps/web/src/lib/todos/todo-document-session.ts` — Workspace editor session, IndexedDB log, and network reconciliation.
- `apps/web/src/lib/todos/todo-document.test.ts` — Concurrent edits, replay, offline deletions, and invalid updates.
- `apps/web/src/lib/todos/todo-document.ts` — Initial document identity, update comparison, and binary merge.
- `apps/web/src/lib/todos/todo-draft.test.ts` — Regression tests for todo draft.
- `apps/web/src/lib/todos/todo-draft.ts` — Multiline draft parsing, validation and partial-failure preservation.
- `apps/web/src/lib/todos/todo-local-store.test.ts` — Regression tests for todo local store.
- `apps/web/src/lib/todos/todo-local-store.ts` — To Do local queue, snapshot cache, and migration markers.
- `apps/web/src/lib/todos/use-chore-view.ts` — Persist the active Chores filter/view for the current profile.
- `apps/web/src/lib/todos/use-simple-todo-lists.ts` — To Do selected list and list creation/removal presentation state.
- `apps/web/src/lib/todos/use-simple-todo-task-actions.ts` — Reusable todos module: use simple todo task actions.
- `apps/web/src/lib/todos/use-simple-todo-task-creation.ts` — Task creation and migration, preserving drafts across errors.

## apps/web/src/lib/trackers

- `apps/web/src/lib/trackers/tracker-model.ts` — Reusable trackers module: tracker model.
- `apps/web/src/lib/trackers/tracker-storage.ts` — Reusable trackers module: tracker storage.
- `apps/web/src/lib/trackers/use-tracker-dashboard-state.ts` — Reusable trackers module: use tracker dashboard state.
- `apps/web/src/lib/trackers/use-tracker-outlook.ts` — Reusable trackers module: use tracker outlook.

## apps/web/src/lib/work-sessions

- `apps/web/src/lib/work-sessions/work-session-operations.test.ts` — Regression tests for work session operations.
- `apps/web/src/lib/work-sessions/work-session-operations.ts` — Reusable work-sessions module: work session operations.

## apps/web/src/server

- `apps/web/src/server/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/server.
- `apps/web/src/server/adaptive-routine-planning.ts` — Server-side module: adaptive routine planning.
- `apps/web/src/server/adaptive-routine-production.test.ts` — Regression tests for adaptive routine production.
- `apps/web/src/server/deadline-pacing.test.ts` — Regression tests for deadline pacing.
- `apps/web/src/server/deadline-pacing.ts` — Server-side module: deadline pacing.
- `apps/web/src/server/entity-mutation-invalidation.test.ts` — Regression tests for entity mutation invalidation.
- `apps/web/src/server/entity-mutation-invalidation.ts` — Server-side module: entity mutation invalidation.
- `apps/web/src/server/life-change-proposals.test.ts` — Regression tests for life change proposals.
- `apps/web/src/server/life-change-proposals.ts` — Command proposal lifecycle and server-side decision validation.
- `apps/web/src/server/planning.test.ts` — Regression tests for planning.
- `apps/web/src/server/planning.ts` — Server-side module: planning.
- `apps/web/src/server/routine-planning.test.ts` — Regression tests for routine planning.
- `apps/web/src/server/transition-reservations.test.ts` — Regression tests for transition reservations.
- `apps/web/src/server/transition-reservations.ts` — Server-side module: transition reservations.
- `apps/web/src/server/workspace-forward.ts` — Forward scoped API requests to authoritative Durable Object.

## apps/web/src/test

- `apps/web/src/test/read-source.ts` — read source project file.

## apps/web/src/types

- `apps/web/src/types/cloudflare-dom-compat.d.ts` — cloudflare dom compat d project file.

## apps/web/src/worker

- `apps/web/src/worker/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/worker.
- `apps/web/src/worker/README.md` — SQLite Durable Object inheritance chain, routing, migrations and notification-retirement boundaries.
- `apps/web/src/worker/lifeos-calendar-feed.ts` — Cloudflare Worker module: lifeos calendar feed; data compatible.
- `apps/web/src/worker/lifeos-device-link.ts` — Issues and redeems expiring, profile-bound device invitations.
- `apps/web/src/worker/lifeos-user-with-calendar-feed.ts` — Inherited Durable Object calendar feeds, availability and upcoming event source handling.
- `apps/web/src/worker/lifeos-user-with-personal-state.ts` — Inherited Durable Object routes for versioned personal-state namespaces.
- `apps/web/src/worker/lifeos-user-with-shared-suite.ts` — Authoritative shared-suite Durable Object: rotation instances, idempotent ops, XP ledger and fan-out.
- `apps/web/src/worker/lifeos-user-with-shared-todos.ts` — Authoritative shared To Do, tombstones, migrations and fan-out.
- `apps/web/src/worker/lifeos-user.ts` — Main SQLite Durable Object implementation and authoritative state.
- `apps/web/src/worker/shared-todos.test.ts` — Regression tests for shared todos.
- `apps/web/src/worker/todo-document.ts` — Transactional storage for the private workspace document.

## Documentation

- `docs/AGENTS.md` — Scoped coding-agent instructions for docs.
- `docs/AGENT_COORDINATION.md` — Cross-chat agent coordination rules, live GitHub evidence hierarchy, PR handoffs and truthful completion status.
- `docs/AI_DEBUGGING_RUNBOOK.md` — Symptom-to-owner diagnosis and safe regression troubleshooting playbooks.
- `docs/AI_HANDOFF.md` — Documentation: AI HANDOFF. Check currency against current product.
- `docs/CURRENT_PRODUCT_CONTRACT.md` — Documentation: CURRENT PRODUCT CONTRACT. Check currency against current product.
- `docs/DECISIONS.md` — Dated product decision log (why LifeOS works as it does); current behavior stays in CURRENT_PRODUCT_CONTRACT.md.
- `docs/DOCUMENTATION_MAINTENANCE.md` — Documentation: DOCUMENTATION MAINTENANCE. Check currency against current product.
- `docs/FILE_INDEX.md` — Documentation: FILE INDEX. Check currency against current product.
- `docs/LIQUID_GLASS.md` — Rules, tokens and verification steps for the phone Liquid Glass layer (`glass.css`).
- `docs/RUNTIME_DATA_FLOW.md` — Documentation: RUNTIME DATA FLOW. Check currency against current product.
- `docs/STATE_COMPATIBILITY.md` — Workspace/profile identity, optimistic queues, migration and Durable Object safety invariants.
- `docs/UI_ARCHITECTURE.md` — Documentation: UI ARCHITECTURE. Check currency against current product.
- `docs/VALIDATION_AND_RELEASE.md` — Verification, automatic CI, Cloudflare release, stale-client, and completion-report guidance.
- `docs/archive/APPLE_LIQUID_GLASS.md` — Archived: superseded early Liquid Glass notes; current rules are in docs/LIQUID_GLASS.md.
- `docs/archive/README.md` — Explains that docs/archive holds superseded contracts and research, not instructions.
- `docs/archive/UPCOMING_UI_RESEARCH_V2.md` — Archived: Upcoming UI research and audit (background only).
- `docs/archive/mobile-first-ui.md` — Archived: superseded October mobile-first UI contract (background only).
- `docs/archive/mobile-visual-audit.md` — Archived: mobile visual audit (background only).
- `docs/archive/upcoming-ui-product-contract.md` — Archived: superseded Upcoming contract; folded into CURRENT_PRODUCT_CONTRACT.md.
- `docs/archive/upcoming-ui-research-sources.md` — Archived: sources for Upcoming UI research (background only).
- `docs/archive/upcoming-ui-research.md` — Archived: Upcoming UI research (background only).

## packages/AGENTS.md

- `packages/AGENTS.md` — Scoped coding-agent instructions for packages.

## packages/commands

- `packages/commands/package.json` — package configuration or tooling metadata.
- `packages/commands/src/index.ts` — Typed commands, proposals, mutations and serialized contracts.
- `packages/commands/tsconfig.json` — tsconfig configuration or tooling metadata.

## packages/core

- `packages/core/package.json` — package configuration or tooling metadata.
- `packages/core/src/index.test.ts` — Regression tests for index.
- `packages/core/src/index.ts` — Shared domain entities and persistence contracts.
- `packages/core/tsconfig.json` — tsconfig configuration or tooling metadata.

## packages/scheduler

- `packages/scheduler/package.json` — package configuration or tooling metadata.
- `packages/scheduler/src/adaptive-routine-policy.test.ts` — Regression tests for adaptive routine policy.
- `packages/scheduler/src/adaptive-routine-policy.ts` — Shared package file: adaptive routine policy.
- `packages/scheduler/src/index.test.ts` — Regression tests for index.
- `packages/scheduler/src/index.ts` — Deterministic schedule planning engine.
- `packages/scheduler/src/recurring-overlap-regression.test.ts` — Regression tests for recurring overlap regression.
- `packages/scheduler/tsconfig.json` — tsconfig configuration or tooling metadata.

## Developer tooling

- `scripts/CANVAS_BRIDGE.md` — Instructions for pairing and running the local Canvas bridge.
- `scripts/agent-status.mjs` — Read-only local and authenticated GitHub status snapshot for cross-agent work, PRs and CI/Cloudflare checks.
- `scripts/agent-status.test.mjs` — Node regression tests for status classification, CLI JSON and non-claims about deployed device revisions.
- `scripts/canvas-bridge-plan.mjs` — Reconcile Canvas assignment states with bridge-owned calendar entries.
- `scripts/canvas-bridge-plan.test.mjs` — Test filtering, deduplication and assignment reconciliation.
- `scripts/canvas-bridge.mjs` — Read the local Canvas MCP session and apply scoped LifeOS changes.
- `scripts/canvas-bridge.test.mjs` — Test sync request sequencing and failure handling.
- `scripts/install-canvas-bridge.ps1` — Pair a local Windows sync task with an encrypted workspace key.
- `scripts/run-canvas-bridge.ps1` — Run the local Canvas sync task with the paired workspace.
- `scripts/update-file-index.mjs` — Update index of all source/config/test/assets and preserve authored descriptions; --check validates staleness.
- `scripts/update-file-index.test.mjs` — Node built-in test fixture suite for tracked-file index correctness, placeholder failure and stable regeneration.

