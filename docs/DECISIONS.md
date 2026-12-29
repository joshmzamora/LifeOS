# Product decisions log

This is a dated record of **why** LifeOS works the way it does, newest first. Current behavior lives in [`CURRENT_PRODUCT_CONTRACT.md`](./CURRENT_PRODUCT_CONTRACT.md). This file explains how the product got there, so agents don't undo a deliberate choice.

When a decision changes, add a new entry and update the contract. Never edit the contract into a history log.

## 2026-12-29 — Local week rollover, specific UREC overrides, formatted doc recovery and live feed checks

- **Chore weeks roll over in `America/Chicago`:** `mondayKeyOf` previously used UTC, flipping weeks on Sunday evening in Dallas (6 PM CST / 7 PM CDT) and disagreeing with the contract. Moving it to `America/Chicago` keeps existing stored `periodKey` records unchanged and aligns quests, XP, rotation and offline clock rollover with midnight going into Monday local time.
- **Specific UREC dates beat wide break closures:** Live `urec.utdallas.edu` appended daily Jan 4–10 Rec Center West openings below `Dec. 17 – Jan. 10th | Closed`. Picking the narrowest matching override (with later entries breaking ties) prevents broad holiday ranges from hiding published daily openings.
- **To Do document recovery keeps inline formatting:** Dropping bold and links made concurrent restyles feel destructive. Preserving active `ContentFormat` marks while tracking exact `ContentString` clocks keeps recovery lossless without changing older-client compatibility.
- **On-demand live feed check (`npm run check:feeds`):** Browser tests stay fixture-backed for speed and determinism, while the manual script runs Pod's actual UTD parsers against live endpoints. DineOnCampus returns HTTP 403 to non-browser clients and is reported as a warning rather than bypassed.

## 2026-12-25 — Making plans in Events

Roommates can coordinate short outings from Events without adding another tab. Profiles can be selected by anyone with the link, so sharing requires a deliberate tap with a visibility notice. Fixed choices and short windows keep calendar contents and free-form personal details out of the shared record. The optional `meetups` field is independent of campus event RSVPs. A reply or cancellation references the original invitation ID and cannot recreate a closed invitation.

## 2026-12-23: the content audit

Josh: "should this content really be here, and is this really valuable". Three agents went through every screen and marked each item keep, shrink, move or cut. Applied so far:

- **Profiles** is one line, because the roommates rarely switch. Appearance left it (Settings has it), and so does any screen that is already a tab.
- **Settings** went from five phone screens to about one. Nothing was removed: what is set once is inside a row, and calendar tools that feed no current screen are under Advanced. "Edit on the tab bar" went, since holding a tab does it.
- The sidebar shows connection status only when something is wrong.
- **Events** opened on 108 things, about a third of them worth it. A first look is now about 30. Ten filters became five; Career, Comedy, Games, Food and Arts are found by search.
- **Dining** opened on controls and closed stations. Each station now shows its dishes, and counts, dates, the source line and the second status are gone.

Removing anything that would lose a function or data (Track, the To Do document, routines, Detailed layouts) waits for Josh.

## 2026-12-23: one workout screen

Josh: "we have two competing UIs", and "the weakness of the new UI is that the user might not go in that order".

- **The list is gone, in Detailed too.** Two ways to log the same set meant two places to look and two sets of bugs. What only the list could do moved into two sheets.
- **Guess in order, ask out of order.** Moving on by itself saves a tap for whoever follows the plan. After a skip any guess is wrong about half the time, so the screen asks once per exercise and offers the skipped one first, because the taken machine may be free by then.
- Simple and Detailed still differ in what surrounds the workout: home, programs, quests and charts.
## 2026-12-23: the profile button leaves the tab bar

Josh: "bottom bar is too crowded". Tide's tab had made it six buttons.

- **Your profile isn't a place you go five times a day.** It is a round button at the top right, where many apps keep the account. The five tabs got a fifth more room.
- It leaves while a page is scrolled, so it never covers what you read.

## 2026-12-23: private chores wait for their day

Josh about "Just you": "the dates are gonna weird, I shouldn't be seeing stuff ahead of time".

- Finishing a repeating private chore saves its next round at once, and the list showed it in the same place with a date a week away. It looked as if checking did nothing.
- The next round is still saved at once. It is only shown on its day, and **Later** has it for whoever wants to get ahead.
- Shared chores work differently on purpose: they reset for everyone on the same day.

## 2026-12-23: Tide gets its own place

Josh didn't know where Tide should go, called the 3D model "kinda bland", and said its screen "should not be scrollable… everything should fit onto one screen".

- **A tab instead of a strip.** A strip on other screens had to be small, repeated and in the way, and the sheet behind it held everything else in one long scroll. A tab has room for the animal itself, and the other screens got their top back. Tide stays a feature: last in the bar, and removable.
- **The model stayed.** It was never the problem: its eye was a smudge, its skin had no light on it and only the tail moved. It now has eyes, lids, a jaw, rowing flippers and light through water, and it decides for itself where to swim.
- **The world grows with weekly goals.** Tricks used to run out in about two months and growth in three. Ten permanent things take four months or more, and nothing is ever lost.
- **The list of recent moments and the weekly standings are gone.** One line says what happened since your last visit, which is what the list was read for.

## 2026-12-23: Gym tells you what to lift

Josh agreed to a plan for Gym and asked for clean animations and a look at other gym apps. Reviews of Hevy, Strong, Alpha Progression and others complain most about taps per set, and praise last time's numbers beside the set and a target for the next one.

- **The next weight was already in the code, tested and never shown.** `gym-coach.ts` replaces it. Its rules are cautious because a set is one tap: it never raises a lift after an unfinished workout, and never puts the heaviest weight on the sets that led up to it.
- **One exercise at a time, in Simple only.** Detailed keeps the full list, and Simple can open it.
- **Still no rest timer.** It was removed on purpose.
- **Simple Gym's one mention of Tide is the finish screen**, where the XP is earned.

## 2026-12-23: a website in front of the app

Josh asked for a way to choose the Home Screen icon before adding it, liked that the website once looked different from the app, and wanted "a little demo" that explains all the tabs.

- **One page per icon.** iPhone has no icon choice for web apps, but it takes the icon from the page being added. Changing the tag with a script may work; a page that is loaded with the right one surely does.
- **The demo is the app.** It uses the real tab bar, cards and events, so it can't show something Pod no longer has.
- **Strangers get their own profile.** The site is public, and a new browser used to land in Josh's profile. That default remains only for browsers that already used the app and for new installs, which now ask who they are for.
- The three rings and the single ring come from the mark itself: three roommates, one Pod.

## 2026-12-22: Calendar becomes Events

Josh: "they already have their own calendar", "I don't think they need an agenda. I don't think they need a week", "For You is the best", and the events need "to be actually interesting". That week the list was museum displays repeated daily, university closings and master's info sessions.

- **One feed instead of three views.** Week, Agenda, the schedule checks and their filters are gone. An event goes to Apple or Google Calendar with a tap.
- **Dallas joins campus.** Only sources with an open feed. Visit Plano uses the same software as Comet Calendar. Ticketmaster and SeatGeek would add concerts and the Mavericks, but need a key Josh has to create.
- **One saved copy of Dallas.** The site runs on `workers.dev`, which has no edge cache, so a Durable Object keeps each source's list, as it does for dining menus.
- **Rules pick, not a model.** They are free, instant, work offline and can be read and tested. Out of 303 listings that day, 83 were left, led by a free trivia night.
- **I'm in.** Suite plans are what a shared app can do that a calendar can't. They live in the shared suite, like chores.
- The view ID `upcoming` and tab key `calendar` stay, because saved tabs and links use them.

## 2026-12-22: LifeOS becomes Pod, and everyone makes it theirs

Josh: "LifeOS feels very computerized". After some thirty names he chose **Pod**: a small group that sticks together. It must not lean on Tide the orca, which stays one feature with its own look, so Tide's standings tab became Crew and the orca leap moved from the app's opening to Tide's screen.

- **Mark.** The word as three linked rings, for three roommates. Upside down it is still "pod", so the opening turns it over. Green and lime rather than the first sketch's orange, which looked like Claude's own brand.
- **Personal.** Josh wants "the user can choose the colors, choose the animations, choose the vibe". Vibes are ready-made sets; color, lettering, corners and motion can each be changed. The icon can't follow, as iPhone fixes it when the app is added.
- **Tabs may move now.** The rule that tabs switch without animation made the app feel "miles away from being a proper thing". Content now arrives with a spring, but the tab itself still opens at once and takes taps.
- **Calendar** is "kind of iffy" to him; see the entry above.
- Saved accents of `tab`, the old default, read as `pod` (`withLook` in `preferences.ts`). A copy without `lettering` comes from an older version, which also drops looks it doesn't know when it saves; such a copy never overrides a chosen look.

## 2026-12-22: motion first, glass only on what floats

Josh wants the installed app to feel like a regular one, and asked whether glassmorphism is right for it. Glass stays on controls that float over content (the dock, toasts). Cards and lists sit on a nearly flat backdrop with nothing to blur, Apple advises against glass in the content layer, and the November glass layer had already been folded back. What felt like a website was motion: sheets rose smoothly but vanished in one frame and ignored a finger. So motion comes first: sheets, then full screens, then small moments, then slightly clearer glass on the dock (64% light, 62% dark, from 84% and 82%). Its quiet labels got stronger at the same time, so on every screen they read better than before: at worst about 6.7:1 in light and 5.4:1 in dark, over a filled button. Tabs still switch instantly, as in iPhone apps.

## 2026-12-16: a desktop version of its own

Josh asked for a "custom desktop version". At 1440px the app was the phone layout beside a sidebar, with most of Chores, Gym and To Do empty and no view of the whole day. Computers now open on Home, a dashboard each profile arranges, with a full sidebar, number keys and Ctrl+K. It is the same app and data, not a second code base: one breakpoint, one stylesheet. Home reuses the name of no retired screen; it lists what already exists and does not plan the day, so it is not the old Today or Plan Day.

## 2026-12-16: everyone's To Do is shared, planted routines are gone

- **To Do.** Josh: "anyone should access the website and click profile and see their to do". Joel and Arav got the same per-profile shared workspace Josh had, To Do returned to the menu, and it opens on the shared lists instead of the private document. This replaces the 2026-10 rule that only Josh's list was shared.
- **Removed.** The 22 routines and two blocks (sleep, flex time) LifeOS had added to Josh's calendar, deleted once from saved data by title (`retired` in `josh-profile.ts`); Track's Study section with its class schedule; and the private Outlook link only Study used.

## 2026-12-15: Simple defaults, customizable tabs and consistent hold menus

- **Simple Gym and Chores by default.** Daily use needed fast, uncluttered screens: Gym now opens to the next workout with targets and one Start button (no splits, XP or facility card by default), and Chores opens to a quiet checklist for Yours, Anyone and Roommates. Detailed layouts keep XP, weekly quests, programs and filters one switch away in Settings for anyone who wants them.
- **Shared added chores without XP.** Roommate-added chores now live on the shared suite Durable Object (`SharedChore`) with Once / Daily / Weekly / Every 2 weeks / Monthly repeats instead of staying trapped in one profile's private tasks. They award no XP so adding custom chores never distorts Tide or suite standings.
- **Customizable shell and look.** Every profile can customize up to five tabs (hold/right-click a tab or edit in Settings), launch tab, accent color, text size and Tide strip visibility (`tideBar`, off on Simple Gym/Chores by default while Tide stays reachable from Profiles or a Tide tab).
- **Consistent press-and-hold menus.** A single `useHold` / `HoldMenuSheet` gesture (450ms hold, right-click, or desktop `⋯` button) replaces ad-hoc per-screen menus across tabs, Calendar events, Tide bar, Simple Gym, Simple Chores, active workout exercise headers and Gym history.

## 2026-12-11: Tide, one shell, More inside Profiles

- **Tide.** Josh asked to unify Gym and Chores gamification around one animal the suite takes care of, "something like Shamu the orca", shown in a consistent top strip and linked across profiles. Chores feed Tide and workouts train it, so the existing suite XP drives everything and no new ledger was needed. "Shamu" is SeaWorld's trademark, so the default is Tide (renamable, shared). Research on Finch, Habitica, Duolingo and couple-pet apps set the rules in `ORCA.md`: no guilt or death, weekly goals rather than daily streaks, split roles, celebrate once. The leaderboard, quests and badges moved from the Chores board into Tide's sheet.
- **More inside Profiles.** Josh liked that Profiles held quick links "like Comet links" and asked to "merge both, clean and professional". The profile button now opens Profiles plus To Do, Campus hours, Settings, UT Dallas links and Appearance. The restricted "basic profile" shell is gone; every profile has the same layout.
- **Removed:** My Calendar (week view and its compare, workload and month code) and the More page. Saved events stay in storage, and `week`/`more` links redirect to Calendar. To Do, Track, Settings and Campus hours were restyled with the shared parts instead of being deleted.

## 2026-12-10: one stylesheet, one design

Josh asked for one unified CSS file and a fix at the root, because screens and animations didn't match. Six ordered layers (23,900 lines) had accumulated 326 colors, 60 radii, 30 durations, 13 easings and 1,377 `!important` declarations. Each redesign had been added on top of the last, and contract tests pinned individual values, so fixes had to preserve the drift.

`lifeos.css` was rewritten from scratch around tokens and shared parts for the four live tabs, on phone and desktop. This replaces the phone-only `glass.css` layer from 2026-11-15; its look lives on as the app-wide material. CSS for screens with no route was removed while their code and data stayed. Tests that asserted CSS strings were replaced by `css-contract.test.ts` and end-to-end checks. Chores lost the page animation it kept from being a page under More.

## 2026-11-17: current-state documentation and issue-driven agents

- `CURRENT_PRODUCT_CONTRACT.md` was rewritten to describe only current behavior. Older dated sections had begun to contradict each other.
- Superseded research and contracts moved to `docs/archive/`.
- Autonomous and scheduled agent runs now work only from GitHub issues labeled `agent-ready`, at most one open PR at a time (see `AGENT_COORDINATION.md`). Hourly self-directed sweeps had produced many small polish PRs, some of which reversed each other.

## 2026-11-17: stale agent PRs salvaged

Draft PRs #657 and #658 (Nov 2–3) held real bug fixes but conflicted with the Nov 14–15 redesign. They were rebased onto the Liquid Glass `main` as one change. Where both touched the same behavior, `main`'s newer version won: Track request handling, To Do landmarks, the phone sync dot and Gym contrast. The fixes kept include:

- chore visibility after creation, focus trapping and duplicate-finish protection
- the editor base styles and Calendar month selectors
- removing hand-written `-webkit-backdrop-filter`, which disabled blur in Chrome

## 2026-11-15: iPhone Liquid Glass

The installed iPhone app adopted an iOS 26-style glass material, owned by `glass.css` and phone-only (since replaced by `DESIGN_SYSTEM.md`). It replaced the boxed accent-rail phone masthead, the four-tile phone title mark, flat pure-black phone pages and the untinted dock.

- **To Do** became grouped glass cards with round checks, a summary line and a capsule list picker.
- **Gym** on phones uses the training green with theme-aware text, so primary actions no longer look disabled.

## 2026-11-14: daily-first phone navigation

- The dock became Upcoming, To Do, Dining and More, so the daily flows are one tap away.
- More links straight to Gym and Campus hours. The intermediate UTD shortcuts popup was removed.
- Dining became the default UTD section, with a day-keyed, cache-first menu.

## 2026-10-28: Upcoming is the default calendar screen

Upcoming became the default dock destination, and My Calendar is reached through the content switch. For You shows short previews (three recommendations on phones, four on desktop) instead of metric dashboards.

## 2026-10-27/28: To Do stays native

For a few hours To Do used Josh's Google Doc instead of in-app entry (PR #624). That was reversed the same day (#625): tasks are edited inside class checklists in LifeOS. The Google Doc integration is retired.

## 2026-10-16: clean-history cutover

`main` became the canonical branch. `legacy/main` was a read-only recovery snapshot, and `clean-main` was the staging branch for the migration.

**2026-11-30:** both branches were retired so `main` is the only long-lived branch. `clean-main` was fully merged into `main`; the pre-cutover history is kept as the `legacy-main-2026-10-15` tag.

## 2026-12-25: signing in is an option

Josh wants Face ID only as an option in Settings: nobody is made to sign in, and nothing changes for people who leave it off. It locks one person's To Do list on the server. Without accounts nothing proves who a profile belongs to, so a lock needs two weeks of history on the device and a three-day notice that any device can stop, and Pod's owner can reset it. See [PROFILE_LOCK.md](PROFILE_LOCK.md).

## 2026-10-15: Josh's shared To Do list

Josh's list is shared across all his devices through one predictable Durable Object, with no login. This was chosen for zero setup despite the unauthenticated access risk. Joel and Arav stay isolated. Older per-device Josh lists are recovered once without deleting the originals.

## 2026-10-14: notifications, performance and mobile To Do

- **Notifications removed:** no permission prompts, push, chore alerts or morning/evening reminders. Only cleanup hooks remain.
- **Performance first:** cached content shows immediately and refreshes quietly. Secondary screens load on demand.
- **Mobile To Do** uses a flat button menu, never a dropdown, with inline per-list entry and Completed as a menu choice.
- **No floating +.** Editors open from the screen that owns them (2026-12-11).
- **PWA splash:** only in installed standalone mode. It clears on readiness and fails open after seven seconds.

## October 2026: Gym

- Rest countdowns and rest controls were removed by request. Old rest fields stay readable.
- Joel's Push/Pull/Legs program is a read-only published reference that other profiles copy, never a live link.
- Gym sync conflicts are merged explicitly. Cloud writes never overwrite another device's newer version.

## August 2026: planning architecture

The deterministic scheduler, WorkSessions, academic course model and life-change proposals were introduced (issue #85). The server-side planning, deadline pacing and adaptive routine code remains. The Today and Plan Day screens that exposed it were retired in October. Bringing back a planning surface is an open product decision.
