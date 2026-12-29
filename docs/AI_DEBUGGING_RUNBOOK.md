# AI debugging runbook: follow the state, not the symptom

Read `AGENTS.md`, `docs/AI_HANDOFF.md`, `docs/RUNTIME_DATA_FLOW.md` first. This is a practical routing guide, not permission to change unrelated code. Run checks locally. Only trigger a manual deployment when explicitly requested.

## Triage before editing

1. Reproduce or trace the reported path. Record view, device class, Safari/PWA vs browser, theme, online/offline, and whether the error is first launch, tab revisit, or only after deployment.
2. Confirm branch/commit in source and compare with the actually deployed revision when relevant. Old service-worker assets can make correct code appear broken. Do **not** rename the service worker’s shell cache. Activation can delete files still needed by open pages.
3. Determine the real owner: **UI state, local cache, API/network, worker persistence, or remote public source**. Read nearest scoped `AGENTS.md` and owner tests.
4. State an expected behavior and a failure hypothesis. Change the canonical owner once; avoid adding competing CSS overrides, duplicate hooks or a second persistence path.
5. Verify success **and failure** behavior, especially profile switching, offline, date boundaries, and long content. Note any checks you could not run.

## Symptoms → owners → checks

| Symptom | Start at | Before changing |
| --- | --- | --- |
| Unexpected launch page, icon or profile | [Installation and first launch](#installation-and-first-launch) | Record the URL, browser or installed mode and whether this device has opened Pod before |
| PWA waits forever | `components/mobile-pwa-launch-screen.tsx`, `lib/hooks/use-lifeos-store.ts` | Distinguish cached-ready from live refresh; preserve seven-second fail-open |
| Old UI still appears after merge | deployed revision, `public/sw.js`, `components/service-worker-registrar.tsx` | Confirm actual device is serving current build; do not assume code regression |
| Gym workout missing | [Missing Gym data](#missing-gym-data) | Check profile, device linking, save warnings and unfinished sessions before touching storage |
| To Do draft disappears/duplicates | `todo-task-composer.tsx`, `lib/todos/todo-draft.ts`, `lib/hooks/use-shared-todos.ts` | Trace queue-before-ack; preserve unsaved suffix and profile scope |
| To Do shows wrong list | `lib/todos/simple-todo-model.ts`, `use-simple-todo-lists.ts` | Check Personal/class markers and unknown list preservation |
| Dining blank/spinning | `utd-dining-panel.tsx`, `utd-campus-panel.tsx`, `lib/integrations/utd/client-view-cache.ts` | Check date+venue key, same-day saved menu, independent status fetch |
| Event not persisted or lost offline | `lib/hooks/use-lifeos-store.ts`, `lib/storage/indexed-db-snapshot-cache.ts`, Worker | Check optimistic queue vs remote revision before changing UI |
| Profile data crosses users | `lib/storage/profile-storage.ts`, `workspace.ts`, `profile-todos-routing.ts`, worker | Trace both profile and workspace identifiers through the request |
| Wrong date / DST / schedule | `lib/dates/`, `lib/planning/`, `packages/scheduler/` | Use explicit timezone; test spring/fall DST, overnight and recurring cases |
| Floating nav/editor overlaps keyboard | `app/lifeos.css`, `lib/pwa/native-app-chrome-runtime.ts` | Verify visual viewport, safe-area, keyboard and sheet active states |
| AI proposes changing stored content | `lib/commands/`, `server/life-change-proposals.ts`, `packages/commands/` | Validate explicit approval, revision and exact command scope |

## Installation and first launch

Start with the [iPhone installation steps](../README.md#install-pod-on-iphone). Reproduce first visits in a fresh test context. Leave the user’s saved workspaces and offline edits intact.

| Symptom | What to check |
| --- | --- |
| The install page stopped appearing | In `apps/web/src/app/layout.tsx`, the browser redirect applies to a bare `/` without a query or fragment. **Just look around** sets `pod.front-door.v1`. Use `/get` to reopen the installer directly. |
| A different icon appears after installation | Compare the chosen style with the HTML after tapping **Add to Home Screen**. In `components/front-door.tsx`, a selection different from the served icon loads `/get/<id>?add`. For Varsity with One ring, expect `/icons/varsity-ring-180.png` and manifest start URL `/?icon=varsity-ring`. The default Pod word icon starts at `/`. |
| The icon is right but the app colors differ | `lib/brand/first-launch.ts` preserves an existing profile’s appearance. Compare with a new test profile before diagnosing a broken icon. |
| **Who are you?** appears again after an interrupted launch | The installed app keeps `pod.profile-pending.v1` until a profile or guest choice is saved. Complete the choice and reopen. If it repeats, inspect whether the choice persisted. |
| Edits made in the tour disappeared | `/get/demo` uses temporary data. Reproduce in the app before investigating sync. |

Run `npm run test:e2e -- front-door.e2e.ts` from `apps/web` for routing, demo isolation, first launch and icon metadata. For an actual iPhone, record the icon shown on the Home Screen, the first screen after opening it and the screen after reopening. WebKit emulation cannot confirm the installed icon.

## Missing Gym data

First preserve the device that still has the workout. If there’s a save warning, [export a private backup](../README.md#missing-a-workout-on-another-device) before closing Pod. Never put a backup, workspace key or personal workout details in a bug report.

| Observation | Next check |
| --- | --- |
| Visible on one device only | Confirm both devices share a profile and linked workspace. Matching profile names alone do not establish a Gym link. |
| History lacks a session that was in progress | Check Gym Home for an active or recovered workout. Unfinished sessions stay separate from completed logs. |
| Import button missing | Check for an active workout on the destination. Leave it intact. The import control returns when the session ends. |
| Import rejected | Check the selected profile and original export. The app validates the format, profile ID and Gym state. Keep the original file unchanged. |
| Devices disagree after reconnecting | Trace queued writes and revision conflicts in `lib/storage/personal-state-client.ts`. See [Gym recovery and conflicts](RUNTIME_DATA_FLOW.md#gym-manual-recovery-and-conflict-ui) before attempting a merge. |

For a regression, use a test workspace. Run `npm test -- src/lib/storage/gym-sync-safety.test.ts src/lib/storage/gym-sync-survival.test.ts` from `apps/web`. Record any failing seed. For a browser reproduction, use `e2e/gym-recovery.e2e.ts` with the [Worker test setup](VALIDATION_AND_RELEASE.md#iphone-end-to-end-tests).

## Scenario: fix slow or blank UTD Dining

1. Record the selected Dallas date, meal, venue and exact message. Try the [Dining checks](../README.md#check-dining-and-campus-hours) first. An active filter can hide dishes even when the feed is healthy.
2. Trace `utd-hub.tsx` → `utd-campus-panel.tsx` → `utd-dining-panel.tsx`. The menu request should proceed independently of campus and open-status requests. The alternative venues view requires current evidence that the hall is closed today.
3. Compare the venue and date in `lib/integrations/utd/client-view-cache.ts` with the request to `app/api/integrations/utd/dining/menu/route.ts`. A retry can still return saved data. Check the [two cache layers](../apps/web/src/lib/integrations/utd/README.md#dining-refresh) before attributing the delay to the service worker.
4. Compare [live feed results](VALIDATION_AND_RELEASE.md#interpreting-live-campus-checks) with `npm run test:e2e -- dining.e2e.ts` in `apps/web`. The browser fixtures cover a failed status feed, a failed refresh with saved dishes and favorites. A passing fixture cannot verify today’s live menu.

## Scenario: fix a To Do sync bug

Follow UI composer/list → `use-simple-todo-task-creation.ts` → `use-shared-todos.ts` → `lib/storage/shared-todos.ts` → `app/api/shared-todos/route.ts` → `worker/lifeos-user-with-shared-todos.ts`. Confirm the correct profile/workspace scope, operation ID, local snapshot revision, queued changes and tombstones. If a request fails after partially saving multiline input, retain the exact unsaved suffix. Never clear the queue or rewrite old keys as a cosmetic repair.

## Scenario: change mobile presentation

Start with `apps/web/src/app/lifeos.css`, the only stylesheet. Find the part in section 3 that lists the element's class, then any layout rule in sections 4 to 6. Change the token or the part when the problem shows on more than one screen (see `DESIGN_SYSTEM.md`).

## Scenario: release appears unchanged

Follow the [release and stale-client checklist](VALIDATION_AND_RELEASE.md#stale-client-checklist). Capture the merge SHA, Cloudflare result, live manifest build and device’s offline status separately. If the saved app is current but data is missing, trace the affected feature’s sync path. Refreshing app files cannot replay a lost edit.

## How to report

Use: **Root cause → exact paths changed → preserved behaviors → checks actually run → checks not run → remaining device/production uncertainty → PR/commit → verified Cloudflare build/deployment status (if available).**
