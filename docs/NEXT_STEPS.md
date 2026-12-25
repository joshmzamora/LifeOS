# Next steps

Started 2026-12-16. The December 23 review used `bad59ee3` as its baseline. This is the to-do list for LifeOS itself: what is worth doing next, where the code is and how to know it is finished. [`CURRENT_PRODUCT_CONTRACT.md`](./CURRENT_PRODUCT_CONTRACT.md) describes how the app works now, and [`DECISIONS.md`](./DECISIONS.md) says why.

**How to use it.** To start one, tell an agent "do step 4 in `docs/NEXT_STEPS.md`". Delete a step in the same PR that finishes it. Line numbers go stale, so this file names files and functions instead. This list does not authorize scheduled or self-directed runs: those still need an issue labeled `agent-ready` ([`AGENT_COORDINATION.md`](./AGENT_COORDINATION.md)).

Paths are relative to `apps/web/src/` unless they start with `docs/`.

## December 23 review

[PR #722](https://github.com/joshmzamora/LifeOS/pull/722) covers Tide and the audit fixes. The review traced the main app flows, local queues, Worker writes, campus caches and offline release path. It included workspace packages, Canvas bridge tests, docs tooling, dependency checks, browser flows and large-list tests. External campus services use fixtures in the browser suite. No login, profile privacy, suite membership or Smart Home changes.

- **Chores** used to remove a local task immediately after queueing its shared copy. At the 100-chore limit the server can return a valid snapshot without adding it. The move now checks the acknowledged copy first. A pending share can temporarily leave two rows; the move finishes by itself once the suite has the copy. Both the form and server now count completed one-offs for the same 14 days.
- **Tide** uses ordered shader thresholds for the ocean and orca. The greeting resets when a retained tab closes. To check ambient play, leave Tide alone during the day for about 35 seconds, try dragging mid-chase, and repeat with reduced motion. No XP should change.
- **Test coverage** now includes the six core tests in `npm test`. Device linking exercises independent To Do documents, edits, settings, one-use codes and unlinking. Worker test storage is per port. The removed Gym tracker regression already had coverage.
- **Remaining limits** include the UTC week boundary below and the Gym focus screen's in-memory Do later order. A full reload loses the order, though the unfinished sets remain. Check this before promising automatic return across restarts.

## Only Josh can do these

### 1. Try it on a real iPhone

Automated checks cover WebKit and headless Chromium. Installed iPhone behavior still needs a device check.

1. Open the installed app. Force-quit it and reopen it once, so it loads the newest version.
2. Hold a tab, drag it somewhere else, remove one and add one. Close and reopen the app and check the order stayed.
3. Start the next workout in Gym, log a set and finish. Check that it appears in History.
4. Add a chore, check it off, and confirm a roommate's phone shows it.
5. Open To Do as Josh, Joel and Arav.
6. On a computer, open the site in Chrome or Edge. Drag a Home card, and press Ctrl+K and the number keys.

**Done when:** each item works, or the broken ones are written down with a screenshot.

### 1b. Run the iPhone test page

Settings → Advanced → **iPhone checks** (`apps/web/public/lab/`) checks on a real phone what an installed web app may do: haptic click, tilt, AR, sound, Lock Screen audio, video, passkeys, two phones in step and protected storage.

**Done when:** the results are in. Then delete the folder, its row in `settings-view.tsx`, `e2e/lab.e2e.ts`, `/lab/hello` in `custom-worker.ts` the `/lab/` lines in `public/_headers` and the `/lab` check in `lib/suite/tide-room.test.ts`. Tide's own screen now has the tilt, the sounds and AR, and finishing something clicks, so those stay.

### 2. Decide on a login

Anyone with the link can pick a profile, then read and change its To Do list, unless that person turned on **Lock with Face ID** in Settings ([PROFILE_LOCK.md](PROFILE_LOCK.md)). That covers the list only, and nobody has to use it. Try it on a real iPhone first: set it up, close Pod fully, unlock a second device, and stop one before it starts. [Issue #665](https://github.com/joshmzamora/LifeOS/issues/665) covers putting Cloudflare Access (an emailed code or Google sign-in) in front of the site.

Decide who gets in. Before turning it on, make an exception for `/calendar/*` (the public `/calendar/<token>.ics` feed) so subscribed calendars keep updating, and check that signing in works inside the installed iPhone app.

**Done when:** #665 is closed with a yes or a no.

### 3. Ask Joel and Arav when the chore week should start

Weeks are counted in UTC (`mondayKeyOf` in `lib/suite/suite-model.ts`), so the chore week changes on Sunday at 6 PM Dallas time in winter and 7 PM in summer. Midnight going into Monday is probably what people expect.

If they want it changed, use `America/Chicago` dates there. The same function dates XP, quests and the rotation, so test the week before and after the change, and both daylight-saving weekends. Existing records must keep their week.

**Done when:** they have answered and, if it changes, tests cover Sunday evening in winter and summer.

## Fixes, most important first

### 9. Make Gym logging faster on phones

[Issue #667](https://github.com/joshmzamora/LifeOS/issues/667) (`agent-ready`) has the likely slow spots and the rules. Measure first with `npm run test:perf` in `apps/web`, fix the biggest one, and never delay saving to gain speed.

**Done when:** the acceptance list in #667 passes, with before and after numbers.

## Smaller cleanup

### 10. Retire the Fall 2026 class lists

To Do still builds class lists from `lib/personalization/josh-courses.ts`, and for Joel and Arav from the class events in their profiles (`profile-courses.ts`). Ask for the spring classes or confirm there should be none. Tasks carry their list's marker, so never drop or rename a marker: lists that still have tasks must stay reachable.

**Done when:** empty old class lists are gone and every old task can still be found.

### 11. Free reserved time when a shared task is finished

Planned work sessions count as busy (`workSessionBlocksTime` in `lib/planning/calendar-availability.ts`). Finishing the matching task in the shared list doesn't end its session, so planning can still report a conflict.

**Done when:** a test finishes a shared task and its future planned time is free again, while past sessions are unchanged.

### 13. Replace the brittle styling tests

[Issue #663](https://github.com/joshmzamora/LifeOS/issues/663) (`agent-ready`) has the scope. Add the missing browser test before deleting the old check.

## Loose ends on GitHub and Josh's computer

- **PR [#681](https://github.com/joshmzamora/LifeOS/pull/681)** (expand Dining stations by default) is older than the current design. Decide whether it is still wanted, then redo it on `main` or close it.
- **Commit `d4470172`** ("Highlight More in the dock while Gym or Campus hours is open") exists only in Josh's own `LifeOS` folder. The tab bar has been rebuilt since, so check whether it is still needed before updating that folder. Don't reset the folder first.

## Finishing any step

1. Branch from the latest `main`.
2. Make the change and its test, then run `npm run lint`, `npm run typecheck`, `npm test` and the matching e2e file ([`VALIDATION_AND_RELEASE.md`](./VALIDATION_AND_RELEASE.md)).
3. Update the docs the change affects, and delete the step here.
4. Open a PR and merge it. Cloudflare publishes `main` by itself; check that **Workers Builds: lifeos** passed.
