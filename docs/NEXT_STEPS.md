# Next steps

Started 2026-12-16. This is the to-do list for LifeOS itself: what is worth doing next, where the code is and how to know it is finished. [`CURRENT_PRODUCT_CONTRACT.md`](./CURRENT_PRODUCT_CONTRACT.md) describes how the app works now, and [`DECISIONS.md`](./DECISIONS.md) says why.

**How to use it.** To start one, tell an agent "do step 4 in `docs/NEXT_STEPS.md`". Delete a step in the same PR that finishes it. Line numbers go stale, so this file names files and functions instead. This list does not authorize scheduled or self-directed runs: those still need an issue labeled `agent-ready` ([`AGENT_COORDINATION.md`](./AGENT_COORDINATION.md)).

Paths are relative to `apps/web/src/` unless they start with `docs/`.

## Known limits

- The browser suite uses fixtures for campus services, so a changed feed shows up only in the live app.
- Words that come back after a To Do document line was restyled lose bold and links.

## Next performance checks

1. Compare installed startup and the first usable tap after a long absence on a physical iPhone. Check profile switching with a weak connection. WebKit covers a stalled subscription lookup.
2. Check mixed-height Gym History and To Do lists on iPhone with larger text. Scroll away from an open edit and back, then check draft contents and position. Profile remaining long frames during steady scrolling.

## Only Josh can do these

### 1. Try it on a real iPhone

Automated checks cover WebKit and headless Chromium. Installed iPhone behavior still needs a device check.

1. Open the installed app. Force-quit it and reopen it once, so it loads the newest version.
2. Hold a tab, drag it somewhere else, remove one and add one. Close and reopen the app and check the order stayed.
3. Start a workout in Gym, enter weights on two rows, switch to Focus mode and back, then finish. Check that the sets appear in History.
4. Add a chore, check it off, and confirm a roommate's phone shows it.
5. Open To Do as Josh, Joel and Arav.
6. On a computer, open the site in Chrome or Edge. Drag a Home card, and press Ctrl+K and the number keys.
7. Check off a chore, tick a task and log a set. Each clicks once.
8. In Tide's **Extras**, try Sounds, Tilt the water and Tide in your room. The water should stay level when the phone tips.
9. Watch the opening from a cold start, and the hand-over from iOS's own launch image.

**Done when:** each item works, or the broken ones are written down with a screenshot.

### 1b. Run the iPhone test page

Settings → Advanced → **iPhone checks** (`apps/web/public/lab/`) checks on a real phone what an installed web app may do: haptic click, tilt, AR, sound, Lock Screen audio, video, passkeys, two phones in step and protected storage.

**Results so far (Josh's iPhone, December 2026):** the click works on a visible and a hidden switch, tilt asks once, the AR model swims, sound mixes with music and follows silent mode, Lock Screen audio shows and resumes, a film plays in Messages, Face ID works twice in a row, and storage is already protected. **Two phones in step hasn't been tried.** Only that one still matters: it decides One Ocean (step 4).

**Done when:** the two-phone result is in. Then delete the folder, its row in `settings-view.tsx`, `e2e/lab.e2e.ts`, `/lab/hello` in `custom-worker.ts` the `/lab/` lines in `public/_headers` and the `/lab` check in `lib/suite/tide-room.test.ts`. Tide's own screen now has the tilt, the sounds and AR, and finishing something clicks, so those stay.

### 2. Decide on a login

Anyone with the link can pick a profile, then read and change its To Do list, unless that person turned on **Lock with Face ID** in Settings ([PROFILE_LOCK.md](PROFILE_LOCK.md)). That covers the list only, and nobody has to use it. Try it on a real iPhone first: set it up, close Pod fully, unlock a second device, and stop one before it starts. [Issue #665](https://github.com/joshmzamora/LifeOS/issues/665) covers putting Cloudflare Access (an emailed code or Google sign-in) in front of the site.

Decide who gets in. Before turning it on, make an exception for `/calendar/*` (the public `/calendar/<token>.ics` feed) so subscribed calendars keep updating, and check that signing in works inside the installed iPhone app.

**Done when:** #665 is closed with a yes or a no.

### 3. Ask Joel and Arav when the chore week should start

Weeks are counted in UTC (`mondayKeyOf` in `lib/suite/suite-model.ts`), so the chore week changes on Sunday at 6 PM Dallas time in winter and 7 PM in summer. Midnight going into Monday is probably what people expect.

If they want it changed, use `America/Chicago` dates there. The same function dates XP, quests and the rotation, so test the week before and after the change, and both daylight-saving weekends. Existing records must keep their week.

**Done when:** they have answered and, if it changes, tests cover Sunday evening in winter and summer.

## Next feature, when Josh says so

### 4. One Ocean

Two or three phones side by side show one ocean, and Tide swims from one to the next. The design, limits and cost are in [`archive/pwa-research.md`](./archive/pwa-research.md) under "One Ocean". Start only after Josh reports "smooth" for the two-phone check in step 1b. If it is "laggy", build the semester film (idea 10 there) instead. Build it in this order: one shared Tide for everyone who has the screen open, then side by side.

It earns no XP, sends no notifications, and works exactly as today when alone or offline.

## Smaller cleanup

### 5. Check the winter break hours before January 4

Rec Center West's hours for January 4 to 10 came from a page that may change. Compare them with [UREC](https://urec.utdallas.edu/) before January 4, 2027.

**Done when:** Gym and Campus hours show the official hours for that week.

### 6. Retire the Fall 2026 class lists

To Do still builds class lists from `lib/personalization/josh-courses.ts`, and for Joel and Arav from the class events in their profiles (`profile-courses.ts`). Ask for the spring classes or confirm there should be none. Tasks carry their list's marker, so never drop or rename a marker: lists that still have tasks must stay reachable.

**Done when:** empty old class lists are gone and every old task can still be found.

## Loose ends on GitHub and Josh's computer

- **Finished branches.** Check that each branch tip matches a merged pull request before deleting it. Preserve branches with new commits or open pull requests. Settings → General → **Automatically delete head branches** can keep future merged branches tidy.
- **Commit `d4470172`** ("Highlight More in the dock while Gym or Campus hours is open") exists only in Josh's own `LifeOS` folder. The tab bar has been rebuilt since, so check whether it is still needed before updating that folder. Don't reset the folder first.

## Finishing any step

1. Branch from the latest `main`.
2. Make the change and its test, then run `npm run lint`, `npm run typecheck`, `npm test` and the matching e2e file ([`VALIDATION_AND_RELEASE.md`](./VALIDATION_AND_RELEASE.md)).
3. Update the docs the change affects, and delete the step here.
4. Open a PR and merge it. Cloudflare publishes `main` by itself; check that **Workers Builds: lifeos** passed.
