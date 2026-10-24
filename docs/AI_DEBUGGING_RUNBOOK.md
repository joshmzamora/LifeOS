# AI debugging runbook: follow the state, not the symptom

Read `AGENTS.md`, `docs/AI_HANDOFF.md`, `docs/RUNTIME_DATA_FLOW.md` first. This is a practical routing guide, not permission to change unrelated code. No CI dispatch or deployment without explicit authorization.

## Triage before editing

1. Reproduce or trace the reported path. Record view, device class, Safari/PWA vs browser, theme, online/offline, and whether the error is first launch, tab revisit, or only after deployment.
2. Confirm branch/commit in source and compare with the actually deployed revision when relevant. Old service-worker assets can make correct code appear broken. Do **not** repeatedly increment service-worker cache versions to hide a stale deployment.
3. Determine the real owner: **UI state, local cache, API/network, worker persistence, or remote public source**. Read nearest scoped `AGENTS.md` and owner tests.
4. State an expected behavior and a failure hypothesis. Change the canonical owner once; avoid adding competing CSS overrides, duplicate hooks or a second persistence path.
5. Verify success **and failure** behavior, especially profile switching, offline, date boundaries, and long content. Note any checks you could not run.

## Symptoms → owners → checks

| Symptom | Start at | Before changing |
| --- | --- | --- |
| Mobile + appears on To Do / UTD | `components/lifeos-navigation-shell.tsx`, `lib/hooks/use-app-navigation.ts` | Check restored view; + should be Calendar/Upcoming only; test first-frame flash |
| PWA waits forever | `components/mobile-pwa-launch-screen.tsx`, `lib/hooks/use-lifeos-store.ts` | Distinguish cached-ready from live refresh; preserve seven-second fail-open |
| Old UI still appears after merge | deployed revision, `public/sw.js`, `components/service-worker-registrar.tsx` | Confirm actual device is serving current build; do not assume code regression |
| To Do draft disappears/duplicates | `todo-task-composer.tsx`, `lib/todos/todo-draft.ts`, `lib/hooks/use-shared-todos.ts` | Trace queue-before-ack; preserve unsaved suffix and profile scope |
| To Do shows wrong list | `lib/todos/simple-todo-model.ts`, `use-simple-todo-lists.ts` | Check Personal/class markers and unknown list preservation |
| Dining blank/spinning | `utd-dining-panel.tsx`, `utd-campus-panel.tsx`, `lib/integrations/utd/client-view-cache.ts` | Check date+venue key, same-day saved menu, independent status fetch |
| Event not persisted or lost offline | `lib/hooks/use-lifeos-store.ts`, `lib/storage/indexed-db-snapshot-cache.ts`, Worker | Check optimistic queue vs remote revision before changing UI |
| Profile data crosses users | `lib/storage/profile-storage.ts`, `workspace.ts`, `profile-todos-routing.ts`, worker | Trace both profile and workspace identifiers through the request |
| Wrong date / DST / schedule | `lib/dates/`, `lib/planning/`, `packages/scheduler/` | Use explicit timezone; test spring/fall DST, overnight and recurring cases |
| Floating nav/editor overlaps keyboard | `app/lifeos.css`, `lib/pwa/native-app-chrome-runtime.ts` | Verify visual viewport, safe-area, keyboard and sheet active states |
| AI proposes changing stored content | `lib/commands/`, `server/life-change-proposals.ts`, `packages/commands/` | Validate explicit approval, revision and exact command scope |

## Scenario: fix slow or blank UTD Dining

Follow `utd-hub.tsx` → `utd-campus-panel.tsx` → `utd-dining-panel.tsx` → `client-view-cache.ts` → `app/api/integrations/utd/dining/menu/route.ts`. A menu fetch must not depend on completed gym/campus-status requests. Cache keys include local dining date and location ID; never display stale dishes from another date. If a cached same-day menu exists, display it while the background refresh runs; a failed update must not erase the visible menu. Distinguish "official source unavailable" from a true absence of dishes.

## Scenario: fix a To Do sync bug

Follow UI composer/list → `use-simple-todo-task-creation.ts` → `use-shared-todos.ts` → `lib/storage/shared-todos.ts` → `app/api/shared-todos/route.ts` → `worker/lifeos-user-with-shared-todos.ts`. Confirm the correct profile/workspace scope, operation ID, local snapshot revision, queued changes and tombstones. If a request fails after partially saving multiline input, retain the exact unsaved suffix. Never clear the queue or rewrite old keys as a cosmetic repair.

## Scenario: change mobile presentation

Start with `apps/web/src/app/lifeos.css`, which imports `styles/foundation.css`, `styles/mobile.css`, `styles/desktop.css`, `styles/components.css`, and `styles/product.css` in that order. Find the owning selector across those layers and inspect later cascade rules before editing; do not add competing overrides or change shared navigation styles to fix unrelated UI. Mobile PWA and ordinary browser use different viewport/standalone modes. Keep minimum 44px hit areas and 16px text fields without making every visible element enormous. Inspect both themes and the safe-area/keyboard combination. If request is "simpler", remove chrome and duplicate controls instead of nesting more cards.

## Scenario: release appears unchanged

Cloudflare Workers Builds **automatically builds and deploys eligible `main` pushes when its build succeeds**; GitHub Actions validation is independent and runs on pushes and pull requests targeting both `main` and retained `clean-main` (see `.github/workflows/ci.yml`). CI cancels in-progress runs superseded by newer commits on the same ref, so verify checks for the actual latest SHA rather than treating a cancelled older run as a failed validation. A merged PR does not prove the Cloudflare build passed. Check the commit's **Workers Builds: lifeos** result, production Worker version, installed service worker/cache, and network responses. Existing browser tabs/PWAs may need a reload. Only after comparing the served revision should you change code or bump cache version. Ask before manually triggering a deployment.

## How to report

Use: **Root cause → exact paths changed → preserved behaviors → checks actually run → checks not run → remaining device/production uncertainty → PR/commit → verified Cloudflare build/deployment status (if available).**
