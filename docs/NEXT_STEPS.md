# Next steps

Use this list for unfinished work. [Current product behavior](CURRENT_PRODUCT_CONTRACT.md) and [decision history](DECISIONS.md) live separately. Scheduled runs still need an issue labeled `agent-ready` under the [coordination rules](AGENT_COORDINATION.md).

Paths are relative to `apps/web/src/` unless they start with `docs/`.

## Known limits

- The browser suite uses fixtures for campus services; run `npm run check:feeds` on demand to verify live UTD endpoints against the parsers.

## Gym browser tests

### Install page demo

At `2abed15`, the [demo test](../apps/web/e2e/front-door.e2e.ts) found seven **Log set 1** buttons in Upper A. Each exercise has one. An isolated WebKit replay scoped the button to the **Smith Bench Press** region and passed the full scenario, including the checks for demo isolation.

**Next change** — Scope the click to that exercise in the tracked test and rerun the install suite. Keep the list layout in this scenario so it covers the default experience.

### Device linking test

At `f07b7fa`, 10 of 11 WebKit cases in [device-link.e2e.ts](../apps/web/e2e/device-link.e2e.ts) passed. The workout case timed out before unlinking because it looked for **Smith Bench Press weight** in the default set list. A separate replay that tapped **Focus mode** immediately after **Start Upper A** passed the original workout, XP and task assertions.

**Next change** — Use the Focus mode step in the tracked test and rerun all 11 cases. Keep the checks for cancelling the unlink, reconnecting and sending each pending change.

## Device checks and decisions

### 1. Try it on a real iPhone

Use the [offline access check](../README.md#pwa-behavior) first. Record the device, iOS version, text size and whether Pod was installed. Keep simulator results separate.

| Flow | Check |
| --- | --- |
| Launch and return | Watch the transition from the iOS launch image. Try the first tap after a cold start and again after several hours away. |
| Navigation | Hold a tab, reorder it, remove one and add one. Reopen Pod and check the order. Switch profiles on a weak connection and confirm the selected profile, open tab and To Do list. |
| Gym | Enter weights on two rows, switch to Focus and back, then finish. Confirm both sets appear in History. |
| Long lists | With larger text and wrapped titles, scroll away from a draft and back in both To Do and Gym History. Check the text and scroll position. Note any visible pauses. |
| Feedback and sync | Check a task, log a set and finish a chore. Each action should click once. Confirm the shared chore updates on a second phone. |
| Tide | In **Extras**, try Sounds, Tilt the water and Tide in your room. Check that the water stays level when the phone tips. |

**Desktop companion check** — In Chrome or Edge, drag a Home card and try Ctrl+K and the number keys.

**Done when** each flow has a recorded result. Include steps and a screenshot for any failure, with personal details hidden.

### 1b. Run the iPhone test page

Settings → Advanced → **iPhone checks** (`apps/web/public/lab/`) checks on a real phone what an installed web app may do: haptic click, tilt, AR, sound, Lock Screen audio, video, passkeys, two phones in step and protected storage.

**Results so far (Josh's iPhone, December 2026):** the click works on a visible and a hidden switch, tilt asks once, the AR model swims, sound mixes with music and follows silent mode, Lock Screen audio shows and resumes, a film plays in Messages, Face ID works twice in a row, and storage is already protected. **Two phones in step hasn't been tried.** Only that one still matters: it decides One Ocean (step 4).

**Done when:** the two-phone result is in. Then delete the folder, its row in `settings-view.tsx`, `e2e/lab.e2e.ts`, `/lab/hello` in `custom-worker.ts` the `/lab/` lines in `public/_headers` and the `/lab` check in `lib/suite/tide-room.test.ts`. Tide's own screen now has the tilt, the sounds and AR, and finishing something clicks, so those stay.

### 2. Decide on a login

Anyone with the link can pick a profile, then read and change its To Do list, unless that person turned on **Lock with Face ID** in Settings ([PROFILE_LOCK.md](PROFILE_LOCK.md)). That covers the list only, and nobody has to use it. Try it on a real iPhone first: set it up, close Pod fully, unlock a second device, and stop one before it starts. [Issue #665](https://github.com/joshmzamora/LifeOS/issues/665) covers putting Cloudflare Access (an emailed code or Google sign-in) in front of the site.

Decide who gets in. Before turning it on, make an exception for `/calendar/*` (the public `/calendar/<token>.ics` feed) so subscribed calendars keep updating, and check that signing in works inside the installed iPhone app.

**Done when:** #665 is closed with a yes or a no.

## Next feature, when Josh says so

### 4. One Ocean

Two or three phones side by side show one ocean, and Tide swims from one to the next. The design, limits and cost are in [`archive/pwa-research.md`](./archive/pwa-research.md) under "One Ocean". Start only after Josh reports "smooth" for the two-phone check in step 1b. If it is "laggy", build the semester film (idea 10 there) instead. Build it in this order: one shared Tide for everyone who has the screen open, then side by side.

It earns no XP, sends no notifications, and works exactly as today when alone or offline.

## Smaller cleanup

### 5. Retire the Fall 2026 class lists

To Do still builds class lists from `lib/personalization/josh-courses.ts`, and for Joel and Arav from the class events in their profiles (`profile-courses.ts`). Ask for the spring classes or confirm there should be none. Tasks carry their list's marker, so never drop or rename a marker: lists that still have tasks must stay reachable.

**Done when:** empty old class lists are gone and every old task can still be found.

## Loose ends on GitHub and Josh's computer

- **Finished branches.** Check that each branch tip matches a merged pull request before deleting it. Preserve branches with new commits or open pull requests. Settings → General → **Automatically delete head branches** can keep future merged branches tidy.
- **Commit `d4470172`** ("Highlight More in the dock while Gym or Campus hours is open") exists only in Josh's own `LifeOS` folder. The tab bar has been rebuilt since, so check whether it is still needed before updating that folder. Don't reset the folder first.

## Finishing any step

1. Branch from the latest `main`.
2. Make the change and its test, then run `npm run lint`, `npm run typecheck`, `npm test` and the matching e2e file ([`VALIDATION_AND_RELEASE.md`](./VALIDATION_AND_RELEASE.md)).
3. Update the docs the change affects, and delete the step here.
4. Merge the validated PR. For runtime changes, verify the Cloudflare build and live assets using the [release guide](VALIDATION_AND_RELEASE.md).
