# Verification and release guide

Cloudflare Workers Builds is connected to the GitHub repository and automatically builds/deploys successful pushes to canonical production `main`. GitHub Actions is not used. Run applicable local checks before merging. The pre-cutover history is the read-only `legacy-main-2026-10-15` tag. Cloudflare build failures block publication; a merged commit is not proof of a successful deployment. Verify the GitHub **Workers Builds: lifeos** check and the actual browser/PWA version before asserting the user sees new code.

## Which checks matter?

| Change | Minimum local checks | Additional checks |
| --- | --- | --- |
| Docs and agent instructions | `npm run docs:check`; `npm run docs:test` when editing index tooling | Validate all new paths/anchors and code references |
| UI markup and styling | Targeted Vitest + lint/typecheck; `npm run test:e2e` for To Do, Gym or Dining flows | 320/375/390/430px, landscape, desktop; light/dark, keyboard, safe areas, long/empty/error data |
| Cache or PWA service worker | Focused cache/worker tests + worker build | Offline/online transition, reload, stale code after update, installed iOS |
| Storage / migrations / commands | Affected tests, typecheck, Worker build | Old snapshots, retries, idempotency, profile switch, duplicate/conflicting updates |
| Scheduling and timezone | Scheduler/date tests with explicit timezone | DST, overnight, recurrence, task/work-session boundaries |
| Campus feed parsers | Affected parser tests; `npm run check:feeds` on demand | Live UREC, Library, Parking, and Localist responses; Dining HTTP 403 is warned (never spoofed) |

## Available commands (run only when needed)

From repository root, with Node.js 22:

```sh
npm run docs:check
npm run docs:test
npm run agents:test
npm run agents:status # read-only local snapshot; GitHub token needed for private remote status
npm run agents:status -- --paths apps/web/src/components/gym-surface.tsx # PR overlap review for planned files
npm run agents:status -- --pr 542 # review actual changed files for PR 542 (read-only)
npm run agents:status -- --pr 542 --summary # local Markdown overlap report; advisory
npm run lint
npm run typecheck
npm test
npm run build:worker
npm run test:e2e   # builds the Worker, starts it with empty local state, runs iPhone WebKit flows
npm run check:feeds # on-demand smoke check of live UTD endpoints (never runs in CI)
```

## Interpreting live campus checks

Run `npm run check:feeds` from the repository root. [The script](../scripts/check-live-feeds.mjs) reads public sources directly. It does not exercise the deployed Worker, the device cache or the rendered screens.

| Check | What a pass establishes | What still needs checking |
| --- | --- | --- |
| UREC | The parser returned at least one facility. | Confirm the specific facility, Dallas date and applicable break or holiday hours. |
| Library | The parser returned a value for today’s hours. | A closed day can pass. Check the date before reporting an outage. |
| Parking | The parser found at least one garage. | Check the garage in question. Zero available spaces is a valid count. |
| Dining | The periods endpoint returned parseable JSON. A missing or non-array `periods` field also reports zero. | Check the selected meal and its dishes separately. Zero periods alone establishes neither closure nor an outage. |
| Localist | The next-seven-days query returned at least one event. | Other campus and Dallas event sources are outside this check. |

A Dining HTTP 403 produces **WARN**. A warning alone leaves the command successful. Any **FAIL** sets a nonzero exit status. Record the Dallas date, source, counts and warnings alongside the exit status. Use the [Dining runbook](AI_DEBUGGING_RUNBOOK.md#scenario-fix-slow-or-blank-utd-dining) to investigate what the user saw.

## iPhone end-to-end tests

`npm run test:e2e` (Playwright, `apps/web/e2e/*.e2e.ts`) runs real user flows at an iPhone 15 viewport in WebKit against the real OpenNext Worker with local Durable Objects:

- To Do: inline add, complete, persist across reloads, offline queue then sync to a second device, per-list drafts, class-card deadline pacing.
- Gym: start a routine, log a set, finish with confirmation, find it in History after a reload.
- Gym recovery (`gym-recovery.e2e.ts`): a lost reply, lost browser storage, two phones logging one workout and a newly linked phone all keep every set.
- Lock with Face ID (`profile-lock.e2e.ts`, Chromium with a virtual authenticator, Arav's list): the notice and stopping it, unlocking with a passkey, code or link, signing out, and offline changes that wait. A test that fails halfway leaves the list locked for the next ones.
- Dining: show today's menu when the status feed is down, keep same-day dishes when a refresh fails.
- Private chores (`private-chores.e2e.ts`): one next round after closing Pod mid-save, a lost reply, an offline check, and two linked devices.
- Simple layouts (`simple.e2e.ts`): the next workout with one Start button and no Tide, a chore shared between two phones, editing tabs by holding, and Settings choices that survive a reload.
- Home and desktop (`home.e2e.ts`, `desktop.e2e.ts`): Home cards act on the real lists and can be arranged, number keys and Ctrl+K, scrolling on every screen, Settings links and right-click menus.
- Offline changes (`offline-changes.e2e.ts`): a rejected change shows the bar, and Retry and Discard both clear it.
- Offline files across releases (`offline-releases.e2e.ts`): the real app and service worker behind a small server that changes release. An open page opens Gym after its files left the server. History and the document open during an interrupted update. Advanced checks the saved app on a narrow screen, resumes an update and verifies it while the page stays open. The earlier worker upgrades and rolls back, and full storage keeps the app. It also needs Chromium (`npx playwright install chromium`), because WebKit on Linux can crash when connections are cut.
- Screen load errors (`screen-load-error.e2e.ts`): a missing screen file shows the message, nothing reloads by itself, Reload opens the screen and Open Events leaves it.
- To Do sharing: each profile's list opens on any device and stays apart from the others.
- Tide (`orca.e2e.ts`): one screen without scrolling at two sizes with every panel, play, weekly rewards, the shared name, reduced motion, the offline drawing, and the strip for a bar without the tab.
- Tide's voice (`tide-voice.e2e.ts`): silent until turned on, only on its screen, quiet in the background and back after returning.
- Tilting water (`tide-tilt.e2e.ts`, simulated sensor): asks only from its switch, listens only on Tide's screen, a no changes nothing, and the picture turns the right way in portrait and landscape.
- Tide in your room (`tide-room.e2e.ts`): only with AR, the link and file Apple's viewer needs, no early download, and Extras at every size.
- The website (`front-door.e2e.ts`): a phone's browser lands on it, the chosen icon is the one in the page's head, the demo plays, every screen opens in it and the browser keeps it from real data, looking around gets a private profile, and an installed app opens in its icon's colors and asks once who it is for. `lib/brand/brand.test.ts` checks that every icon's files exist and that its colors match the stylesheet. Every other spec starts past the website (`startInApp` in `fixtures.ts`).
- Events (`events.e2e.ts`, stubbed feeds, fixed clock): the best thing tonight leads, the weekend has its rail, notices stay out, chips and search narrow it, I'm in reaches a roommate's open app and comes back, the calendar file is valid, Not for me survives a reload and isn't offered for a plan, a plan follows its event to a new date, and one source being down still shows the other. The rules themselves are in `lib/events/picks.test.ts`.
- The opening (`launch.e2e.ts`): stopped and moved by hand through its frames, so it doesn't depend on the machine's speed. It fails if the word comes back, the app jumps, the first frame isn't the launch image, a reload shows the word, or a loading photo shows an icon.
- App feel: long-press doesn't select controls but inputs stay selectable, re-tapping the active tab scrolls to the top, every profile gets the same tabs, every iPhone launch image is linked and loads, and the tab bar's highlight follows a finger and opens the tab it is let go on. A vibe changes color, lettering, corners and motion and survives a reload (`simple.e2e.ts`).
- Screens (`screens.e2e.ts`): Settings opens over a tab, swiping back returns to it at the same scroll position, and swipes walk back through the tabs, one at a time even in quick succession, and can start on a text field; a tap during a slide still counts.
- Small motions (`moments.e2e.ts`): finished tasks leave without a gap or overlap, and a segmented highlight ends on the last choice.
- iPhone's click (`touch-click.e2e.ts`): a finger's tap on a chore, task or set lands on a native switch once, and only then. Whether the phone clicks needs a real iPhone.
- Pod stats (`pod-stats.e2e.ts`): the note comes once per person and nothing is counted before it, visits and reloads, no typed text in any request, turning off, deleting, guests and offline.
- Sheets (`sheets.e2e.ts`): they slide away when closed, follow a finger, spring back or close, and keep a form with typed text.
- Tap targets: every visible, enabled control on Events, To Do, Dining, Profiles, Settings, both Chores layouts, Track, Campus hours, Tide, both Gym layouts, an active workout, the hold menu and the tab editor has a 44x44px hit area. It hit-tests from each control's centre, so `::after` touch rows count and hidden or covered controls don't. Prefer this over a CSS-string assertion when adding a phone control.

Each run starts from empty Wrangler state (`apps/web/.wrangler/e2e-state`) and stubs only third-party campus feeds, so it never touches production data or depends on UTD's servers. First-time local setup: `npx playwright install webkit chromium` in `apps/web`. Run the suite locally when applicable; `E2E_SKIP_BUILD=1` reuses a current Worker build. Playwright reports remain local.

`npm run test:perf` (in `apps/web`, config `playwright.perf.config.ts`, specs `e2e/*.perf.ts`) is opt-in profiling and never runs in CI. It seeds thousands of tasks and workouts, checks that virtualized To Do and Gym History stay bounded, and logs launch, navigation and scroll timings. For uniform task and workout fixtures, compare mounted row height (`rowHeight`) with the change in total scroll height (`heightChange`). The 60-frame steady scroll allows up to one row of drift. Large jumps log drift for diagnosis. The PERF_DOCK_TITLES probe uses simulated touchscreen taps in WebKit and measures pointer release to the first frame with the active tab and a visible title. It measures the screen shell, which can appear before data or imagery. Events is already open on launch. PERF_TOOL_RELEASE measures the first frame with the History search field or the To Do document body after pointer release. It uses a 90 ms mouse press in mobile WebKit and adds 120 ms to script requests after the button appears. Report medians alongside the simulated conditions. Compare numbers only between runs on the same machine.

Prefer an end-to-end test over a new source-shape "contract" test (asserting CSS strings or markup) when the behavior can be exercised in a browser. Contract tests break on every redesign without proving the app works; retire one when an e2e test covers the same behavior. WebKit emulation still does not prove installed-PWA standalone behavior, safe areas or the real keyboard; report those as unverified unless checked on a device.

`npm run dev:ui` uses Next dev without full Cloudflare API behavior. `npm run dev` builds the Worker and uses Wrangler's local state. Do not confuse UI-only render success with Cloudflare persistence correctness.

## Code review checklist

- Are file ownership and changes inside the agreed scope? Did the PR update relevant docs and `docs/FILE_INDEX.md`?
- Did we avoid regressions to retired UI generations and notifications, and keep production deployment scoped to Cloudflare's `main` pipeline?
- Does new styling use tokens and join an existing part in `apps/web/src/app/lifeos.css`, with no second stylesheet, `!important` or override block?
- Are live vs cached states correctly labeled? Does any source failure erase useful saved content?
- Are offline edits, per-profile data, legacy markers/tombstones, and validation preserved?
- Are keyboard and screen-reader semantics intact? Are iPhone input text and tap targets comfortable?
- Does the PR distinguish static/source review from tests **actually executed**, and record unresolved device/production checks?

## Automatic Cloudflare deployment and manual recovery

Cloudflare Workers Builds is configured outside this repository in the Cloudflare dashboard. Production branch: `main`; build command: `npm run build:worker`; expected deploy command: `npm run deploy --workspace @lifeos/web` from repository root. Confirm current dashboard settings when diagnosing a failed deployment. Successful build checks identify the published Worker version, but verifying what an individual device renders still requires a browser/PWA check. Do not add GitHub Actions workflows. To control build minutes, keep Cloudflare production branch `main` and disable Preview Builds if not needed under Settings > Build > Branch control. Under Build watch paths, include `*` but exclude known documentation-only paths (`docs/*`, `.github/*`, `README.md`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`), never runtime code or package/configuration files. Cloudflare dashboard configuration cannot be enforced by this repository. Run applicable local checks before merging and use the Cloudflare build check on the resulting `main` commit to verify publication. Avoid direct pushes to `main` without local verification.

The `README.md` includes manual OpenNext commands for an explicitly requested recovery deploy. Agents must not execute those commands during normal code editing. If access to the deployment dashboard is unavailable, report that limitation rather than asserting the deployment is missing.

## Stale-client checklist

Check each layer in order. Record where the first mismatch occurs. Keep the existing shell cache, IndexedDB and pending changes intact.

1. **Source.** Identify the runtime change and its merge SHA on `main`. A later documentation commit can have a different SHA without changing the app. GitHub Actions is disabled. Check the PR’s local validation evidence.
2. **Cloudflare.** Inspect **Workers Builds: lifeos** for the relevant SHA. A pending, missing or failed result leaves publication unconfirmed. If a docs-only commit has no build, check build watch paths and the most recent runtime commit.
3. **Live site.** Fetch `/pod-assets.json`, `/` and `/sw.js` from production outside the installed app. The manifest’s `build` is an app build ID, separate from the Git SHA. Confirm it appears in the HTML. Check that the HTML’s static scripts and styles belong to the manifest and each listed file is available. For a byte comparison, use the matching Worker build’s `apps/web/.open-next/assets` and compare the service worker to `apps/web/public/sw.js`. Report availability separately from byte equality.
4. **Saved copy.** On the affected device, use [Offline access](../README.md#pwa-behavior). The check compares the saved shell and file list with the network manifest when reachable. A response from the service worker alone cannot prove a download finished. If an update is incomplete, reconnect and retry.
5. **Open screen.** Finish or preserve drafts before reopening. Retest in the original context, such as the installed PWA or a Safari tab. Record which one you actually checked. A successful server check alone says nothing about which version an open page is running.

For interrupted updates, run `npm test -- src/lib/pwa/reload-app.test.ts src/lib/pwa/service-worker-releases.test.ts src/lib/pwa/service-worker-contract.test.ts` in `apps/web`. The [browser suite](#iphone-end-to-end-tests) covers interrupted downloads in `offline-releases.e2e.ts`.

## Completion report

Provide commit/PR, file paths, user-visible behavior, actual checks and unrun checks, preservation of data, Cloudflare build/deployment evidence (or lack of it), and any remaining follow-up. A source-string assertion alone does not establish runtime correctness.
