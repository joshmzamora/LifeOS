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

Decide who gets in. Before turning it on, make an exception for `/api/calendar-feed` so subscribed calendars keep updating, and check that signing in works inside the installed iPhone app.

**Done when:** #665 is closed with a yes or a no.

### 3. Ask Joel and Arav when the chore week should start

Weeks are counted in UTC (`mondayKeyOf` in `lib/suite/suite-model.ts`), so the chore week changes on Sunday at 6 PM Dallas time in winter and 7 PM in summer. Midnight going into Monday is probably what people expect.

If they want it changed, use `America/Chicago` dates there. The same function dates XP, quests and the rotation, so test the week before and after the change, and both daylight-saving weekends. Existing records must keep their week.

**Done when:** they have answered and, if it changes, tests cover Sunday evening in winter and summer.

## Fixes, most important first

### 4. Say so when an offline change is lost

If the server rejects a change made offline, the screen goes back to the old value with no message. `lib/hooks/use-lifeos-store.ts` already records it (`failedMutationCount`, `failedMutationMessage`) and listens for retry and discard events (`lib/offline/offline-mutation-events.ts`), but no screen uses any of it.

Show one quiet bar, "1 change didn't save", with Retry and Discard, using the existing parts in `docs/DESIGN_SYSTEM.md`.

**Done when:** an e2e test rejects a queued change, sees the bar, and both buttons work.

### 5. Keep To Do working when an old list can't be recovered

`worker/lifeos-user-with-shared-todos.ts` answers 503 when `restoreDeviceTodos` fails, which blocks that device's reads and writes. The rule in root `AGENTS.md` is that recovery must never block the current list. The legacy import just below it already behaves correctly.

Serve the current list, leave the device's old list and its migration marker alone, and retry on a later request. Check first that a late recovery can't bring back deleted tasks or overwrite newer edits.

**Done when:** a test in `worker/shared-todos.test.ts` makes recovery fail, reads and writes still work, and the next good attempt recovers the old tasks exactly once.

### 6. Offer a reload when a screen can't load

After an update, an app left open can ask for a file that no longer exists. There is no `app/error.tsx`, so nothing friendly appears.

Add `app/error.tsx` with a short message and a Reload button. Don't reload automatically in a loop, and don't clear saved data.

**Done when:** an e2e test blocks one screen's script, sees the message, and Reload recovers.

### 7. Keep a removed Gym tracker removed

Finishing a workout calls `markTrackerDoneForDate` in `lib/trackers/tracker-storage.ts`, which adds the Gym tracker back if it was removed.

Only update a tracker that exists, except before trackers have ever been set up. `lib/trackers/use-tracker-dashboard-state.test.tsx` covers today's behavior.

**Done when:** a test removes the tracker, finishes a workout, and the tracker stays gone.

### 8. Show every date of a repeating UTD event

`app/api/integrations/utd/events/route.ts` asks the campus calendar for `distinct=true`, which returns a repeating event once. One check on 2026-12-16 found 4 events where the full list had 25.

Ask for every date, then give each one its own ID, so Week and Agenda show them all. Keep For You to one entry per event so it doesn't fill with repeats. Check the page limit still covers the whole range.

**Done when:** a test with a weekly event shows each date in Week and Agenda, and one entry in For You.

### 9. Make Gym logging faster on phones

[Issue #667](https://github.com/joshmzamora/LifeOS/issues/667) (`agent-ready`) has the likely slow spots and the rules. Measure first with `npm run test:perf` in `apps/web`, fix the biggest one, and never delay saving to gain speed.

**Done when:** the acceptance list in #667 passes, with before and after numbers.

## Smaller cleanup

### 10. Retire the Fall 2026 class lists

To Do still builds class lists from `lib/personalization/josh-courses.ts`, and for Joel and Arav from the class events in their profiles (`profile-courses.ts`). Ask for the spring classes or confirm there should be none. Tasks carry their list's marker, so never drop or rename a marker: lists that still have tasks must stay reachable.

**Done when:** empty old class lists are gone and every old task can still be found.

### 11. Free reserved time when a shared task is finished

Planned work sessions count as busy (`workSessionBlocksTime` in `lib/planning/calendar-availability.ts`). Finishing the matching task in the shared list doesn't end its session, so Calendar can still report a conflict.

**Done when:** a test finishes a shared task and its future planned time is free again, while past sessions are unchanged.

### 12. Make swipe-back remember Gym, Dining and Hours

Those three are sections of one view (`utd`), and the swipe history in `lib/pwa/native-app-chrome-runtime.ts` stores only the view. Swiping back from Gym to Dining doesn't work. Store the section too.

**Done when:** Dining, then Gym, then swipe back returns to Dining.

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
