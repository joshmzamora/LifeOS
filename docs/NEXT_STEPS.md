# Next steps

Written 2026-12-16, checked against `main` at `0f230e1e`. This is the to-do list for LifeOS itself: what is worth doing next, where the code is and how to know it is finished. [`CURRENT_PRODUCT_CONTRACT.md`](./CURRENT_PRODUCT_CONTRACT.md) describes how the app works now, and [`DECISIONS.md`](./DECISIONS.md) says why.

**How to use it.** To start one, tell an agent "do step 4 in `docs/NEXT_STEPS.md`". Delete a step in the same PR that finishes it. Line numbers go stale, so this file names files and functions instead. This list does not authorize scheduled or self-directed runs: those still need an issue labeled `agent-ready` ([`AGENT_COORDINATION.md`](./AGENT_COORDINATION.md)).

Paths are relative to `apps/web/src/` unless they start with `docs/`.

## Only Josh can do these

### 1. Try it on a real iPhone

Everything so far was tested in a simulated iPhone browser (WebKit), never on a phone or in Chrome or Edge.

1. Open the installed app. Force-quit it and reopen it once, so it loads the newest version.
2. Hold a tab, drag it somewhere else, remove one and add one. Close and reopen the app and check the order stayed.
3. Start the next workout in Gym, log a set and finish. Check that it appears in History.
4. Add a chore, check it off, and confirm a roommate's phone shows it.
5. Open To Do as Josh, Joel and Arav.
6. On a computer, open the site in Chrome or Edge. Drag a Home card, and press Ctrl+K and the number keys.

**Done when:** each item works, or the broken ones are written down with a screenshot.

### 2. Decide on a login

Anyone with the link can pick a profile, then read and change its To Do list. Josh accepted this for now. [Issue #665](https://github.com/joshmzamora/LifeOS/issues/665) covers putting Cloudflare Access (an emailed code or Google sign-in) in front of the site.

Decide who gets in. Before turning it on, make an exception for `/calendar/*` (the public `/calendar/<token>.ics` feed) so subscribed calendars keep updating, and check that signing in works inside the installed iPhone app.

**Done when:** #665 is closed with a yes or a no.

### 3. Ask Joel and Arav when the chore week should start

Weeks are counted in UTC (`mondayKeyOf` in `lib/suite/suite-model.ts`), so the chore week changes on Sunday at 6 PM Dallas time in winter and 7 PM in summer. Midnight going into Monday is probably what people expect.

If they want it changed, use `America/Chicago` dates there. The same function dates XP, quests and the rotation, so test the week before and after the change, and both daylight-saving weekends. Existing records must keep their week.

**Done when:** they have answered and, if it changes, tests cover Sunday evening in winter and summer.

## Fixes, most important first

### 7. Keep a removed Gym tracker removed

Finishing a workout calls `markTrackerDoneForDate` in `lib/trackers/tracker-storage.ts`, which adds the Gym tracker back if it was removed.

Only update a tracker that exists, except before trackers have ever been set up. `lib/trackers/use-tracker-dashboard-state.test.tsx` covers today's behavior.

**Done when:** a test removes the tracker, finishes a workout, and the tracker stays gone.

### 9. Make Gym logging faster on phones

[Issue #667](https://github.com/joshmzamora/LifeOS/issues/667) (`agent-ready`) has the likely slow spots and the rules. Measure first with `npm run test:perf` in `apps/web`, fix the biggest one, and never delay saving to gain speed.

**Done when:** the acceptance list in #667 passes, with before and after numbers.

### 15. Send less when nothing changed

`lib/storage/personal-state-client.ts` downloads all six private states in full at every opening, focus and minute, including the whole Gym history. Send the known revision and answer 304, as `/api/todo-document` does. The suite's XP history (`shared-suite.ts`) has the same problem and never shrinks.

**Done when:** a minute with no changes downloads almost nothing.

### 16. Serve campus events from one saved copy

`/api/integrations/utd/events` asks 14 sites on every refresh and waits for the slowest. Dallas events already come from one stored copy (`worker/events-store.ts`); do the same for campus.

### 17. Show when the server refuses a save

`personal-state-client.ts` reports a refused save (400 or 413) as "offline" and retries forever. Say it once in the bar for changes that didn't save.

## Smaller cleanup

### 18. Delete server code nothing uses

Each was searched for on 2026-12-23: most of `lib/integrations/utd/upcoming-radar.ts` (keep `dedupeUpcomingEvents` and its helpers), `importLegacyJosh` in `worker/lifeos-user-with-shared-todos.ts` (keep `/shared-todos/migration`), `handlePlanningRequest` in `server/planning.ts`, the `/notification-coordination` route, the classes-only calendar export, and `isDiningServiceWindowOpen` / `scheduledDiningOpenState`. Never drop a table.

### 10. Retire the Fall 2026 class lists

To Do still builds class lists from `lib/personalization/josh-courses.ts`, and for Joel and Arav from the class events in their profiles (`profile-courses.ts`). Ask for the spring classes or confirm there should be none. Tasks carry their list's marker, so never drop or rename a marker: lists that still have tasks must stay reachable.

**Done when:** empty old class lists are gone and every old task can still be found.

### 11. Free reserved time when a shared task is finished

Planned work sessions count as busy (`workSessionBlocksTime` in `lib/planning/calendar-availability.ts`). Finishing the matching task in the shared list doesn't end its session, so planning can still report a conflict.

**Done when:** a test finishes a shared task and its future planned time is free again, while past sessions are unchanged.

### 13. Replace the brittle styling tests

[Issue #663](https://github.com/joshmzamora/LifeOS/issues/663) (`agent-ready`) has the scope. Add the missing browser test before deleting the old check.

### 14. Bring back the linked-devices test

`device-link.e2e.ts` is skipped because it edits events in the removed My Calendar screen. Rewrite it around To Do's private document or another live screen.

**Done when:** it runs with the rest of `npm run test:e2e`.

## Loose ends on GitHub and Josh's computer

- **PR [#681](https://github.com/joshmzamora/LifeOS/pull/681)** (expand Dining stations by default) is older than the current design. Decide whether it is still wanted, then redo it on `main` or close it.
- **Commit `d4470172`** ("Highlight More in the dock while Gym or Campus hours is open") exists only in Josh's own `LifeOS` folder. The tab bar has been rebuilt since, so check whether it is still needed before updating that folder. Don't reset the folder first.

## Finishing any step

1. Branch from the latest `main`.
2. Make the change and its test, then run `npm run lint`, `npm run typecheck`, `npm test` and the matching e2e file ([`VALIDATION_AND_RELEASE.md`](./VALIDATION_AND_RELEASE.md)).
3. Update the docs the change affects, and delete the step here.
4. Open a PR and merge it. Cloudflare publishes `main` by itself; check that **Workers Builds: lifeos** passed.
