# Current product contract

Current release: Josh, Joel and Arav share one customizable shell on phone and desktop: up to five tabs (Events, Gym, Chores, Dining and Tide, the suite's orca, by default), and a profile button that opens Profiles (including Tide, Campus hours and Settings). Gym and Chores default to a Simple checklist/next-workout layout, with Detailed XP/quest/program views available in Settings. Events is discovery for everyone; saved My Calendar events remain in storage but have no screen.

The app is called **Pod**. The repository, Worker, storage keys, saved markers (`LifeOS list: …`) and request headers keep the old name LifeOS, because renaming them would lose or break saved data; never show that name on screen.

This file describes how Pod behaves **today**. It is the single current UX specification. Source code and tests decide what is true. When this file disagrees with them, fix this file.

Rules for editing this file:

- Describe the current behavior only. If a change replaces a behavior, **rewrite** the old statement instead of adding a new section that "supersedes" it.
- Record why and when a decision was made in [`DECISIONS.md`](./DECISIONS.md), not here.
- Keep each rule in one place. Visual rules live in [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md), storage and network in [`RUNTIME_DATA_FLOW.md`](./RUNTIME_DATA_FLOW.md), and persisted formats in [`STATE_COMPATIBILITY.md`](./STATE_COMPATIBILITY.md).

## Product shape

Pod is for the people who share a suite: what there is to eat, what is open, the gym, chores and quick UT Dallas links, with tasks and a calendar beside them. It is used mostly as an **installed iPhone PWA**. Desktop is a supported second surface with a sidebar, keyboard shortcuts and denser layouts.

Profiles: Josh, Joel and Arav. Each profile has its own workspace. The deliberate exceptions are each profile's To Do list, which opens on any device that picks that profile (see [To Do](#to-do)), and the shared suite (see [Chores and Tide](#chores-and-tide)), which is shared across all three profiles for suite chores, XP summaries and Tide's name only.

Every profile starts with the same five tabs — **Events**, **Gym**, **Chores**, **Dining** and **Tide** — and can customize which destinations sit in the bar (up to five, from Events, Gym, Chores, Dining, Tide, Hours, To Do and Settings), their order, the launch tab, the accent color, text size and Simple vs Detailed layouts. The round profile button at the top right of every screen (last in the computer's sidebar) opens Profiles with the **More** screens (Tide, Campus hours, Settings), UT Dallas links and Appearance. Switching profiles keeps the open tab.

Deterministic domain commands and the scheduler own real commitments. Events never write to the calendar by themselves.

## Design language

Phone and desktop share one design, owned by `app/lifeos.css` and described in [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md).

- Every tab opens with the same large title, one line of detail and at most one control on the right. Dining has a previous / Today / next stepper.
- Content sits in one kind of translucent card over a soft backdrop in the accent's color, which melts and drifts when the tab changes. Pod's own colors are deep green and lime. **By tab** gives Events blue, Gym green, Chores violet and Dining amber.
- The primary action is filled with the accent. The one thing to do next (Simple Gym) sits on deep ground with a button in the second color. Everything else is neutral.
- Tide is a feature with its own ocean look. Nothing else in Pod uses it.
- Every overlay is the same sheet: it rises from the bottom on phones and centers on desktop. Confirmations use it too, never a browser dialog.
- Sheets leave the way they came, however they are closed, and the page behind works at once. On a phone a sheet follows a finger pulling it down from any part that isn't scrolled: a flick or a long pull closes it, a short pull springs back. A form with typed text resists and stays, on its review step too, and confirmations need a button. The next step of a flow takes the last one's place without rising again.
- Every success moment (+XP, badge, level, PR) is the same toast above the dock. It dismisses itself.
- Motion has one curve and two springs. Each dock icon moves on selection and on a repeat tap, unless motion is off or reduced. A repeat tap scrolls to the top only if that screen is still the current route. Tapping the previous tab while the next one loads returns to it. On tab changes the title row stays in place while content arrives from the side, already usable. Full screens and sheets slide. Finishing something fills its circle, draws the tick and throws a small spray; list rows glide to their new places; the highlights of the tab bar and of segmented controls flow to the new choice, and what they switch comes from that side. What is loading shimmers. Reduced motion, reduced transparency and increased contrast are honored.
- Desktop replaces the dock with a sidebar holding the same items, and uses extra columns where they help. Keyboard, hover and focus states are first-class.
- Hierarchy is content-first. Spend the first screenful on content, not controls, helper copy or decoration.

### Baseline for every surface

- **44px minimum hit targets** for persistent controls on phones. A target can look smaller if a pseudo-element extends the hit area.
- **16px text in inputs** on iPhone, so focusing doesn't zoom.
- Secondary phone labels at least about 11px. Don't solve density with unreadable type.
- Correct safe areas, light/dark themes, reduced motion and reduced transparency.
- Primary content never scrolls horizontally. Horizontal scrolling is only for intentional secondary rails, such as the To Do list picker and Hours quick access.
- Essential labels are never clipped mid-word. Long labels wrap.

## Navigation and shell

- **Dock (phone) and sidebar (desktop)** hold up to five customizable tabs (`tabs` preference; default Events `upcoming`, Gym `utd#gym`, Chores `roommates`, Dining `utd#dining`, Tide `tide`), and nothing else on a phone. The profile button is at the top right of every phone screen (`ProfileCorner`), leaves while the page is scrolled and returns at the top; the sidebar keeps it last. `navigation.tsx` owns both.
  - The floating dock is opaque except over Tide. Its highlight starts moving on release, even while the next screen loads. Confirming the same destination keeps the glide in progress. Another tap redirects it from its current position. Tabs open on touch release. A finger sliding along the bar carries the highlight with it, and letting go opens what is under it. Arrow/Home/End keys move between tabs.
  - Tapping the tab you're already on scrolls it back to the top. The tab opens at once; only its paint is behind.
  - A screen that isn't a tab slides in over the tab it opened from, on phones, and **Back** slides it away. In the installed app a swipe from the left edge does the same under the finger, showing the last screen behind it, and can be abandoned. On a tab it goes back through the tabs used before, Gym, Dining and Campus hours included.
  - Hold a tab for 450ms or right-click it. Drag or use arrow keys to reorder. Remove tabs down to one or add up to five. On a full bar, choose a new screen and then the tab it replaces. Done, Escape or tapping outside ends editing. Each change saves immediately. Tabs wiggle unless motion is off. Vibration follows the device setting where supported.
  - The Dining, Gym and Hours tabs always select their UTD section, even when another section is showing.
  - A fresh launch without `?view=` or a saved session view opens the profile's `startTab` preference (Events by default). Reloads and explicit links stay on their own screen. Returning through the icon with an existing session also restores the specific campus section (Gym, Dining or Hours). A saved scroll position can catch up as content loads until the first gesture or key press.
- **Tide** (`tide-view.tsx`) is the last tab: one screen of water, edge to edge, with the dock floating on it. It never scrolls. A saved bar that still had the old four tabs gets it once; someone who arranged their tabs or hid Tide keeps what they had. A bar without the tab can show Tide in a strip instead, above Events and Dining, and above Gym and Chores in Detailed (`tideBar` preference); holding it offers Open or Hide. Tide is always in Profiles → More. See [Chores and Tide](#chores-and-tide) and [`ORCA.md`](./ORCA.md).
- **Profiles** (`mobile-profiles-surface.tsx`) opens from the profile button as the shared sheet:
  - One line says who you are. **Switch** turns it into the three profiles; choosing one reloads the app and keeps the open tab. A new install asks **Who are you?** with nobody marked. It asks again after an interrupted opening until someone answers or taps **Just looking around**. Someone looking around sees "Just looking" and no names until they tap **I live here**.
  - To Do, Campus hours, Tide, Settings and any removed Events, Gym, Chores or Dining screens. The sheet omits screens already on the dock. On a computer the sidebar has them, so the sheet doesn't. Screens open full screen with a **Back** link to the last tab; no tab is lit on a screen that is not in the bar.
  - **Comet links** open Canvas (eLearning), Galaxy (Orion and Polaris), CourseBook, Comet Card, the campus map and the library in a new tab. They also appear directly in the desktop sidebar and in Ctrl/⌘ K search.
  - Focus is trapped, Escape or a tap outside closes it, and focus returns to the opener.
- **Deep links:** `?view=` accepts the live views (`home`, `upcoming`, `roommates`, `utd`, `tide`, `todo`, `settings`). Retired IDs redirect: `week`, `today` and `more` to Events; `campus` to UTD; `gym` to Chores; `track` and `inbox` to To Do (`lib/hooks/use-app-navigation.ts`). `#hours`, `#gym` and `#dining` pick the UTD section.
- **There is no floating + and no global create action.** Editors open from the screen that owns them (Settings → Advanced → Add routine, To Do task options).
- **iPhone checks** (last row of Settings → Advanced) opens a separate temporary page that tests what an installed web app may do on this phone. It uses none of Pod’s data.
- **Typing in a workout:** with the phone keyboard open, the active workout fits the space above it and shows only the exercise, its numbers side by side with the one being typed outlined, the log button and any warning. The first digit replaces the old number, which stays dimmed until then; leaving without typing keeps it. The rest returns when the keyboard closes.
- **Dock hiding:** the dock hides only for an open software keyboard, an editor, Profiles, full-screen Gym or another takeover. A hidden retained Gym never hides the dock on other screens.
- **Retained screens:** `lifeos-workspace-views.tsx` mounts visited screens with React Activity and keeps their state. Events loads eagerly. Other screens and editors mount when opened. Configured Gym, Dining, Chores, To Do, Home, Hours and Settings tabs warm one at a time after half a second without input or scrolling (`lib/navigation/view-preload.ts`). A navigation touch starts its import immediately. Touch, focus and rendering share that load, with a fresh attempt after failure. Tide waits for intent before loading its ocean. Gym opens on the plan alone. Pressing a workout action, Home card link, search result or To Do tool can prepare its code before release. Dragging away or scrolling cancels activation. Data Saver skips this preparation. Opening Profiles no longer preloads every secondary screen. The install page renders its sample calendar once the browser knows the local date.
- **Touch, not page:** on touch screens a long-press on controls, rows and headings doesn't select text or open the callout, and taps have no grey flash. Inputs, editors and event descriptions stay selectable. `:hover` styles apply only on devices that really hover.
- **Consistent press-and-hold menus (`hold-menu.tsx`):** press and hold (450ms) or right-click opens a shared `ModalSheet` action menu across events (I'm in, Share, Official page), the Tide bar (Open, Hide this bar), Simple Gym workouts (Start now, Edit workout, All my workouts), Simple Chores rows (Mark done/not done, Edit, Give to roommate / I'll do it, Remove for everyone, or Share/Remove on private chores), active workout exercise headers (exercise actions), and Gym history rows (Do it again, Edit, Delete). On a wide screen a mouse opens the menu at the pointer, or under its `⋯` button; Escape or a click beside it closes it. On hover-capable pointers, Simple Gym and Simple Chores rows also reveal a `More` (`⋯`) button for the same menu.
- **One `<main className="workspace">` landmark.** A skip link jumps straight to it.
- **First-use loading never drops a request:** Gym start/resume taps are kept until the lazily loaded screen mounts, then run once.

## Why people come back

Pod helps roommates at UT Dallas answer a recurring question quickly, do one small thing and see the result. A favorite is on the menu, a workout picks up after a busy machine, a fish arrives when somebody does a chore. Prefer useful changes since the last visit, immediate feedback, undo and a clear finish. Keep the app quiet when nothing changed. No pressure to check in, streak penalties, made-up activity or push alerts.

## Keeping the /get tour current

The demo on /get is the app itself, so a changed screen is already in it. What needs care is around it, in `components/front-door-demo.tsx`:

- `INSIDE` has one line for every tab key, and `GUIDE` has one thing to try on every tab key. Types catch a missing one; they can't tell whether the wording still matches the screen. Change them with the feature.
- A `deed` in `GUIDE` is something the demo reports when a visitor does it, and `done` answers it. The demo learns of deeds from its pretend server and storage (`components/pod-demo.tsx`, `lib/demo/demo-server.ts`), not from the screens. `TRY` is the order they are offered in.
- A screen that asks Pod's server for something new needs an answer in `lib/demo/demo-server.ts`, or it shows its own error there. Use the app's own rules (`projectSuite`, `projectTodo`) for changes, and invented people and tasks for data. Never real names.

The install sheet selects iPhone/iPad, Android or desktop instructions, with manual switching. Test the browser prompt, the fallback and all icon manifests when changing installation. Run `e2e/front-door.e2e.ts`: it plays the demo, opens every screen from **What’s inside**, and checks that the browser keeps the demo away from real storage and the network.

## Home and desktop

- **Home** (`home-view.tsx`) is the dashboard a computer opens on: To Do, Your chores, Next workout, Coming up, Dining Hall West and Tide. Cards act on the same lists as the full screens and keep no copy. Your chores has your private chores for today too, under **Just you**, for you alone. Coming up leaves out what is Not for me. **Customize** allows dragging (a card moves only to where it then lies under the pointer, and the order is saved when it is let go), and each card's ⋯ (or hold / right-click on its title) moves, widens or removes it. Cards, order and width are saved per profile. A phone can add Home as a tab; it is not one by default.
- Settings → Tabs has **Pod opens on** for the kind of device in hand: Events on a phone and Home on a computer by default, saved separately.
- **Sidebar:** Home first, then the chosen tabs, a divider, then every remaining screen, so a computer shows no Back link. Only the chosen tabs can be moved or removed.
- **Search Pod** opens from the profile menu on phones and Ctrl+K or ⌘K on computers. Find screens by common terms such as lunch and homework. Typing also searches up to six matching unfinished To Do titles across the unlocked list. Chores stay separate. Selecting a task opens its editor in place.
- **Home** shows upcoming private chores under Later and highlights up to three favorite names from the current meal across all stations.
- **Keyboard:** 1–9 open the sidebar screens in order. Ctrl+K (⌘K) opens the command palette: go to a screen, start a workout (or continue the open one), switch profile or theme, or add the typed text as a task. Neither works while typing, in a sheet or in a full-screen workout; in the To Do document Ctrl+K still inserts a link.
- To Do lists, Dining stations and Campus hours flow into columns on a wide screen, and Home’s cards pack without holes.
- Every screen starts with its title in the same place and is at most 1240px wide. Settings is narrower, so a choice stays beside its name. A workout keeps its numbers and buttons together in the middle.
- A mouse resting on a button that is only an icon shows its name.

## Events

**Suite plans** appear on All when search is closed, for suite profiles only. **I’m free** shares 30, 60, 90 or 120 minutes from now. The earliest end is the end of the group's shared time. Missing availability means unknown. **Stop sharing** withdraws your window.

**Make a plan** invites the suite to Dining Hall West, the gym, study or hang out now or in 15, 30 or 60 minutes. Each profile may host one plan alongside one availability window. Others can change their response between I’m in, Maybe and Can’t. The host can cancel. All times use Dallas time. Expired plans drop off the screen. The suite queue delivers offline changes with the original deadline.

Sharing is manual. Anyone with the link can choose a suite profile and see or act on this information. There is no calendar import, location tracking, XP or push delivery for these plans.

Events answers one question: what is worth leaving the house for, on campus and around Dallas? It is not a calendar. Everyone keeps their own, and Pod never keeps a second one. (Its code and links still say `upcoming` and its tab key is `calendar`; saved tabs depend on them.)

**What it shows**, top to bottom:

- **You're going:** events someone in the suite is in for, with their initials. These, and their next nights, aren't suggested again below; other home games still are. An event that moved shows its new time, and one that left its source still shows here until it is over.
- One big card: the best thing tonight, or the best thing coming when tonight has nothing good.
- **Also tonight** (Also today before 4 PM), **This weekend** as a rail of posters (Friday from 4 PM to Sunday), then day by day.
- **A first look is short:** five for today, eight for the weekend, then the best two a day (four on Fridays, Saturdays and New Year's Eve) for two weeks, with at most two from one place. **See N more** shows everything for three weeks. A filter or a search always shows everything it finds.
- **Open for a while:** exhibitions and term-long listings, after See more. **Dates to know:** the few academic dates a student needs, such as breaks and the last day to drop, under All, Campus and in a search only.

**Picking** (`lib/events/picks.ts`, tested rule by rule)

- Left out while browsing: notices, staff and Canvas training, info sessions and open houses for applicants, children's and alumni events, virtual ones, half-term registration dates, and the Comets' away and neutral-site games. Search still finds them.
- Ranked by kind, price, free food, photo, distance, one-off or repeating, and evening or weekend. Restaurant adverts, holiday menus sold as parties, and anything over $60 that isn't a concert, a game or comedy rank last. No place or kind fills the list.
- Something nightly or weekly shows once, as its next time. Home games each show, also several against one team. On campus, equal titles from two clubs and one club's differently named meetings each show.
- An assistant's `priority` on a saved event still counts.

**Controls:** All, Free, Campus, Music and Sports; the search button finds any other kind by word. Hold a card for I'm in, Share and Not for me. **Not for me** hides that event and its other nights and performances on this device, and isn't offered while someone in the suite is in; **Show N hidden** at the end of the list undoes it. On a computer, `/` searches.

**An event's sheet** has **I'm in**, which the roommates see at once, plus **Add to calendar** (Apple or Google), Directions, the event's own page and Share (shows **Link copied** when copying to the clipboard). Profiles outside the suite don't get I'm in.

**Photos** come straight from the organizers' servers, without a referrer. An event without one shows its kind on the profile's deep color.

**Failures:** campus and Dallas load apart; a first launch waits up to three seconds for both, so the big card doesn't change under a finger. When one is down the other still shows, with **Try again**. Half a list never replaces a saved whole one, and an unavailable source is never shown as "nothing on".

Times are Dallas times whatever the phone's own zone.

## To Do

Opens from the profile button, the tab bar (when added) or `?view=todo`, on the task lists. **Document**, beside the search field, opens the private writing page. Holding a task opens its details, like the hold menu elsewhere.

### Document editor

While the editor downloads, **Back to tasks** returns to the current draft. A failed download offers **Try again** on the same screen.

Document starts a freeform document in the current private workspace. It is not part of the shared list. Write, rename, format, insert tables or checklists, find and replace, navigate headings, print, or download HTML or text. The page saves offline and merges concurrent edits across devices linked to the same workspace. If one device restyles, moves or deletes a line while another writes in it, the words it hadn't seen come back once as a normal paragraph with their inline formatting (bold, italic, links, etc.) preserved: next to the line, or at the end of the document if the line changed first. On the first synced visit with saved tasks, the document imports the original section headings, task text, notes, due dates and checked state. Existing writing is preserved. The private document records the import once, so clearing it later is permanent. Document checkboxes are writing content. Calendar tasks and their deadlines stay available under File → Open task lists. Track opens from the task lists' ⋯ menu when the saved Track preference is on.

### Task lists

- **Phone:**
  - A summary line under the title: `N open · N overdue · N due today`, or `All clear`.
  - A **flat, horizontally scrolling row of capsule buttons** for All, Personal, each class or list, and Completed. **Never a dropdown.**
  - Each list is one grouped glass card with a count, round checks, inset hairlines and a "+" entry line at its foot. A list with no open tasks collapses to one row (name and entry line).
  - The selected list scrolls into view.
  - Short phone landscape uses the same picker and targets as portrait.
- **Desktop:** the same capsule picker, with every list shown at once as a document-like checklist grouped by Personal and each class or list. Section counts sit beside the list name.
- The ⋯ button beside the title holds Task details, Track (when enabled) and Remove list.

### Class pacing

- Each class card with open dated work shows one quiet line under its heading, for example `1 overdue · 2 due this week · ~2h left` or `2 due this week · next Fri`. It counts work due today through the next six days, leads with overdue work (shown in the overdue colour), and adds `~Nh left` only when tasks have estimates. Cards with nothing dated in that window show no line. Personal and custom lists never show it (`todoListPacing` in `simple-todo-model.ts`).

### Search

- One search field above the lists searches task titles, notes and due dates across the current view, including rows not yet rendered. It shows `N found` or `No matches`, and Clear resets it. A task being edited stays visible while the search changes.
- Long lists are virtualized: only rows near the viewport are mounted, so search, not in-page find, is how to reach a task far down a long list.

### Entry

- Each list has its own inline entry line. Enter saves. Shift+Enter allows multiline paste, which creates one task per line.
- On phones, an inline Add action appears only while a draft exists and shows "Adding…" while saving.
- Errors keep the unsaved text. After a partial failure, only the unsaved remainder is kept.
- Drafts are kept per list while filtering, and while the document or Track is open, because the lists stay mounted.
- There is no global quick-add field, header Add button, modal composer or floating +.

### Tasks

- Tap a task title or the due date underneath to rename the task. The checkbox toggles completion. The options sheet offers Move to list, details and Delete with Undo.
- High-priority tasks get a coral check ring. Overdue and due-today labels are colored and update at local midnight.
- Closing the options sheet with unsaved changes (Close, a tap outside, Escape) asks **Save**, **Keep editing** or **Discard**; a pull is resisted. If another device deletes the open task, the sheet stays with what was typed and offers **Restore task**.
- A name being typed is still saved if another device finishes or moves the task meanwhile.
- A due date is a day in Dallas and shows as the same day in every time zone. Overdue and due today are judged by the phone's own day.
- A class made on one device shows its name on the others. Classes made before 2026-12-24 show the words left in their saved ID there.
- An async save never refocuses a hidden composer after switching to another list, Completed or Track.

### Track

Track is embedded in To Do and follows the same 44px phone floor. Its menu button and shortcuts open the same dashboard. Back to tasks returns to the current draft in one tap. Track dialogs trap focus, close on Escape and return focus to their opener. Reset today restores the earlier recurring completion baseline.

### Data rules

These are enforced in code. See the To Do section of root `AGENTS.md` for owners.

- Tasks without a list marker are Personal.
- Named personal lists use `personal:<encoded name>`.
- Classes made in To Do use `academic:name:<encoded name>`; older ones are `academic:custom-<words>-<time>`.
- Unknown markers are never reassigned to Personal.
- Physical browser keys containing `shared-josh-todos` stay stable.

### Sync

Sync uses WebSocket updates plus a bounded 60-second HTTP reconciliation while the screen is visible. The offline queue and local caches are profile-scoped and recoverable. Dragging, moving or editing a task changes only what was changed, even from a device that missed newer edits. If two devices edit the same task's notes text, the last one to sync wins.

### One list per person

Josh, Joel and Arav each have one shared Cloudflare workspace (`lifeos-shared-<profile>-todos-v1`). Opening the site and picking a profile shows that person's list on any device, with no link or login, unless that person locked it.

- The Worker restores tasks from a profile's older per-device workspaces once per source without deleting the originals.
- The three lists never mix.
- **Accepted security tradeoff:** chosen by Josh on 2026-12-16. Anyone who can open LifeOS can pick a profile and read or change its list, unless its owner turned on the lock below. Never extend this exception to Calendar or Gym details. The separate shared-suite exception (Roommates) covers suite chores and XP summaries only; it does not share Calendar, Gym details, or tasks.

## UTD: Dining, Hours and Gym

### General

- **Dining is the default UTD section.** Section URLs and per-section scroll positions are retained. Positions update in memory during scrolling and save when scrolling pauses, the screen closes or the page goes into the background. Gym and Dining are tabs; Campus hours (`#hours`) opens from the profile button with a Back link.
- Dining, Hours and Gym data fail independently. Dining never waits on Gym or campus status.
- NetID-only tools stay links. LifeOS never scrapes authenticated data.

### Dining (Dining Hall West)

- **The food first.** Under the title: whether the hall is open and until when, only for today and only while the answer is recent (20 minutes); otherwise the date. Then the meals, then one row per station with its first dishes, so the menu reads without opening anything. A tap shows the rest with descriptions, calories and VG / V / GF. Salad bar, sauces and drinks wait behind one row. A computer shows every station open.
- **A closed day** with no menu says "Closed today" once and lists the places that do open today, never ones that next open another day.
- Swipe horizontally across dishes to move one meal, leaving edge navigation alone. Open a station to heart a dish. A row above the menu shows favorites for the selected date with each meal and station. Tap one to open that meal, reveal the station (even hidden sides) and focus the matching dish. A search or dietary filter limits shortcuts to the current results. Favorites still lead station previews. Common condiments and dinner rolls come after the meal. Show protein only when explicitly supplied in grams.
- Search and dietary filters are behind one button beside the meals.
- A diet badge or filter needs a provider label that states the claim exactly ("Avoiding Gluten" counts as gluten-friendly). An allergen, a negated label or a contradicting one shows no badge. `matchesDiningDiet` decides both.
- The menu is requested independently of open-status and campus-status fetches. A status failure never erases cached dishes.
- The cache is keyed by **location and day**:
  - A validated same-day saved menu (up to 24 hours old) paints immediately, and a refresh runs behind it. Normal freshness is 30 minutes.
  - Mismatched-day or malformed saved or provider payloads are rejected before they paint or overwrite a good cache.
  - Another date's dishes are never shown.
- Installed PWAs following Today advance to the new Dallas date at midnight or when the screen comes back. When browsing a future date, users can jump Back to today.
- A failed refresh keeps saved dishes on screen and offers a manual retry.
- Coming back to the app quietly checks a missing menu again after a minute, and an unposted or saved one after 30 minutes, keeping the chosen meal and open stations.
- The breakfast/lunch/dinner change restores the matching station collapse state. Sections the user chose manually survive ordinary same-meal refreshes.
- The zero-results state has the only filter reset. A menu that isn't there shows one official-source link.

### Hours

- Search, place type, day and open/closed filters come before results.
- Open/closed filters follow live status and scheduled closures. **Open now** returns to today; **Show closed** adds what is closed. Without any data there is one notice with Try again, and no empty counts.
- Published break and holiday dates override a facility's weekly hours, and a specific single-day override beats a wider closure range. A day can list two sessions. In January, spring hours apply once nothing dated or seasonal covers the day.
- The Library and Recreation shortcuts also show closed places. Open now and Clear hide them again.
- Quick access is a horizontal rail, so search and results stay above the fold.
- Dining Hall West's row has a contextual View menu action.

### Gym

In Detailed Gym, **Workout log** sits in the Gym header. The recommended routine comes first, with its original day number. Expand View exercises to preview a routine before starting it. An active session has a single Resume action. Facility details and any hours error follow the training controls.

## Gym

### Profiles and routines

- Sessions, logs, routines, split and targets are scoped to the selected profile.
- In Simple Gym, **Set up Gym** (later **My plan**) previews a three-day, four-day or saved routine rotation and the weight unit. Close discards the draft. Save keeps existing routines, converts weights when needed and returns to the workout screen without starting a session. Setup is hidden during a workout or pending sync conflict.
- **Build my plan** offers two or three full-body sessions or four alternating upper/lower sessions. Goal sets the main rep range, experience sets the workout length and equipment selects exercises. Review all days before saving. Reusing the same choices retains edits. Other rotations stay in the library.
- Gym and Workout log Home share a split picker. Upper / Lower has four sessions. PPL uses the three published Push, Pull and Legs/Abs sessions with their prescribed sets and ranges. Switching adds missing days once and preserves edits, history and active sessions. All shows the complete library. Recommendations follow the selected rotation.
- Joel's original Push/Pull/Legs program is a **read-only published reference** that every profile can view and copy, one routine or all three. Copies get fresh IDs and never link to Joel's data.
- Rec Center West templates are published the same way (`lib/gym/rec-center-west-program.ts`): West Dumbbell Full-Body, West Push/Pull/Legs and West Cardio + Core use only dumbbells, bodyweight, RCW cardio machines and courts — never barbell-rack or plate-loaded-machine dependent. Court sports (badminton, volleyball, basketball) are library cardio exercises.
- New Joel profiles start with that program. Only untouched legacy Joel defaults with no history migrate automatically. An intentionally empty routine list stays empty.
- Routines has My workouts / Joel's program switching. Personal workouts open a dedicated editor for renaming, reordering, adding and removing exercises and editing set and rep targets. The editor autosaves, and a failed save shows a warning without losing the editor.

### Home

Gym supports **Simple** (default) and **Detailed** layouts via Settings → Gym and Chores:

- **Simple Gym** (`simple-gym.tsx`) opens on the next routine. Choose another routine above the preview, start an empty workout, or tap Start. The preview includes a muscle map, set targets, exercise details, an Edit routine action and links to routines, history and progress. The week strip opens History. Continue resumes the active workout.
- **Exercise guides** appear when expanding a built-in strength lift in the Simple preview. During a workout, tap its name in the list or Focus mode and open **How to do it**. Two illustrated positions and short cues use the local app bundle. A separate demo link opens an external exercise reference online. Custom exercises, sports and cardio do not receive a generic guide.
- **Workout list** (`gym-set-list.tsx`) is the default logger in Simple Gym. Rows show the previous performance and editable weight and reps or minutes and distance. Tap the check to log or undo. The set number opens set options. Tap an exercise name for history or its menu for edits. The header keeps the workout summary, rest countdown and Finish available. Focus mode switches to one exercise at a time.
- After logging, **Next** jumps to the highlighted unfinished set without checking it off. It follows superset order and hides with the keyboard or when the workout area is 430px tall or shorter. The list restores the bookmarked row on return. Tap a highlighted **Last** value to copy the previous weight and reps into one unfinished strength set. Undo restores its draft before further edits. Focus shares the silent rest countdown.
- **The next weight (`lib/gym/gym-coach.ts`):** Gym says what to lift. Reps climb to the top of the exercise's range (8–12 without one), then the weight goes up 5 lb or 2.5 kg and the reps start over. If that step is more than a tenth of the weight, two more reps come first. After failure or four weeks away it repeats last time; far below the range it goes about a tenth lighter; an exercise cut short never goes up. Sets with different weights each keep their own. The card shows it, with an arrow when it is heavier, and a new, repeated or extended workout is filled in with it. Warm-up, drop and cardio sets are left alone.
- **Focus mode (`gym-focus.tsx`)** is also the default in Detailed Gym. It shows one exercise (tap its title for the six latest sessions, notes and a top-weight trend excluding warm-ups), the reason for its numbers, last time's sets, two dials (tap or hold the sides, tap the number to type) and one button, so a set done as planned is one tap. It fits one screen down to 320 × 568. The next set is picked by itself and supersets take turns. A new weight carries to the later sets that had the same one. Beating every earlier workout, and this one so far, fills the screen with "New record" for two seconds without blocking the next tap.
- **Swap exercise** in More replaces an unlogged exercise for this session only. The picker starts with its muscle group and prioritizes similar movements. Both Add and Swap support a temporary equipment filter. The new lift uses its own history and keeps the slot and superset. Undo is available for ten seconds or until the replacement changes.
  - **Any order.** **Do another**, or the "2 of 7" above the name, opens the whole workout to jump to anything; swiping and the arrows move by one. In order, finishing an exercise moves on by itself. Once something was skipped it asks **What's next?**, with the skipped one first, and closing that goes there. With one exercise left there is nothing to ask.
  - **The whole workout** also has its name, notes, Add an exercise, Discard and ⋯ for each exercise. **More**, or holding a set, changes the rest: the kind of set, same as last time, plates, incline and calories for cardio, notes, order, superset, and removing a set (with Undo) or an exercise.
- **Plate calculator:** Open a set’s options in the list, or More in Focus. An empty set starts with the bar alone. Enter a total and bar weight or clear the plates and build a load by tapping pairs. The diagram mirrors the plates on both sides. Tap a loaded plate label to remove a pair. A custom target can be kept or changed to an adjacent load. Only Use writes the total to the draft and matching later sets. The plate arrangement stays in the calculator.
- **Finish screen (`gym-recap.tsx`), both layouts:** sets, weight lifted and minutes count up. The scrollable recap shows muscles trained, cardio totals, all improvements with records first, and the next workout in the rotation. **Next time** highlights the first changed working set per exercise. Expand a lift for its targets and the reason. The same progression rules and equipment settings apply as in the logger. The workout goal and XP follow when available. Done and Undo stay visible while the recap scrolls. The workout is saved before it opens. Its buttons ignore the first 0.6 seconds, so a second tap on Finish can't undo it. Done returns to the Gym tab (Simple) or History (Detailed). **Undo finish** is on both. If saving failed it says so, and Done keeps Gym open.
- **Detailed (`utd-gym-panel.tsx` + `gym-home-view.tsx`):** adds the split picker, workout estimates, Tide weekly quest, Rec Center West facility card (cardio space, free weights, multipurpose room, badminton/volleyball courts) with one-tap Copy for each West routine, seven-day training rhythm (from actual completed sessions, with no synthetic streaks or goals) and Joel's program link. Gym's own tab bar routes to Routines and History. Desktop Home uses two columns.

The Simple preview shows muscle groups and the last logged duration when available. Progress compares the two most recent qualifying workouts for the selected lift and metric.

### Active workout

The screen itself is described under [Gym](#gym). These rules hold whatever it looks like:

- **Starting a routine:** a prescribed routine creates its exact working-set count and shows its rep targets. Prefill uses completed historical performances only, looking past unfinished sessions.
- **Do later** moves focus to another unfinished exercise and comes back after that exercise. It never logs or reorders a set. The workout list marks postponed exercises. On this device the profile remembers the selected unfinished set and the return order across closing Gym and reloading. This bookmark never writes to workout history or travels to another device.
- **Screen awake** in the workout’s More menu shares the existing preference with Detailed mode. Active means the browser granted the request. Paused offers a retry. A hidden page releases its lock and the visible workout requests it again. Unsupported browsers still allow logging.
- **Installed shortcuts** open Gym, Dining or To Do when the launcher supports manifest shortcuts. The normal startup tab and installed icon identity are unchanged.
- **Logging sets:**
  - A strength set needs reps.
  - A cardio interval needs a duration and can also log distance, incline and calories. Cardio durations keep second-level precision and round-trip exactly.
  - A logged set is only taken back with **Undo this set**. A second tap within half a second counts as the same one.
  - Editing a completed set keeps it complete while its values stay valid.
- **Undo:** a removed set, or a removed exercise with its sets, place and superset, can be restored for 10 seconds. The offer comes before any other notice.
- **Finishing:**
  - An empty workout can't be finished.
  - A partial finish needs confirmation.
  - Repeated Finish taps save the session only once.
  - Finishing both a workout and the draft a merge kept of it logs the sets they share once. A set the two logged differently stays in both.
  - The saved workout can be undone from History.
  - **Suite XP:** finishing posts one XP summary to the shared suite ledger (40 base + 5 per completed working set capped at +30, cardio-only 25, +15 once for a new PR). The finish screen shows it, with Tide doing its newest trick. Undoing or deleting posts a matching reversal; restoring re-posts. Only the summary is shared — exercises, sets and weights stay in the private profile Gym.
- On mobile, leaving Gym during a workout shows a return button above the dock with set progress and elapsed time. A logged strength set temporarily replaces elapsed time with a silent countdown using the routine’s rest duration. Undo cancels it. Tapping the button resumes Gym.
- **Weights and clock** — Hold a dial to repeat a change or type a number. Coaching advice is reused as the numbers change. A weight adjustment updates linked sets together. Personal records compare prior sessions and the latest completed working sets in this workout. The current set number and exercise progress segment use the training accent. Elapsed time and completed sets appear in the header. Elapsed time refreshes on return from the background.

### History, progress and recovery

- Completed workouts can be edited in place (unsaved drafts stay until Save or Cancel and show **Unsaved edits** when collapsed), deleted with Undo and repeated from their snapshot.
- Tap a strength set number to save optional perceived effort (RPE) from 1 to 10. Lift history shows recorded effort and a collapsible list of actual best weights by rep count. See [Gym research](./GYM_RESEARCH.md) for sources and counting rules.
- **Equipment weights** in the exercise menu can remember a minimum and step for a strength lift on this device. Each profile and unit has separate settings. They apply to warm-ups, Focus dials and future workout suggestions. The preview and Start use the same increments. Saving or resetting leaves active rows and past numbers intact. Cardio has no load settings.
- The exercise menu offers a warm-up calculator before any sets have been logged on a strength lift without existing warm-ups. Quick and Standard use the first working weight and adjustable equipment minimum and step. Previewed loads are distinct and lighter than the working weight. Inserting them preserves the working rows. Previous numbers match warm-ups separately.
- Progress compares rolling 7, 30 or 90 day periods and offers an all-time report. Session time includes cardio. Strength set counts include completed bodyweight sets, exclude warm-ups and cardio, and credit only the primary muscle. Tap a muscle to inspect the contributing exercises. Missing definitions use Other.
- Progress shows per-exercise trends of valid completed working-set best weight and volume. Warmups, incomplete sets and cardio are excluded.
- Profile-tagged JSON export and import work only into the **same** profile. Imports merge by workout ID and keep both conflicting copies with stable recovery IDs.
- **Sync conflicts:**
  - Cloud writes never overwrite a newer version from another device.
  - A conflict offers Merge Gym changes, keeping server and device snapshots. Divergent routines become separate recovery copies. Two copies of the same workout are joined, with every set either one had, once each. If they logged the same set differently, or have different names or notes, the other copy is also kept as a draft. Different unfinished workouts become resumable recovery drafts.
  - Drafts are listed with their set counts under **Unfinished workouts** on Simple Gym and in the workout log's home. Resuming never replaces the current workout. A merge that kept a copy says so in the workout, and Simple Gym links to a waiting merge when no workout is open.
  - A phone recognizes its own earlier uploads, also after a lost reply and a restart, so it never asks to merge with itself.
  - A phone that logged something before it first read the cloud asks to merge. With only defaults, it takes the cloud copy.
  - Weights are normalized to the cloud unit before merging.
  - Cloud hydration never overwrites edits made while a request was in flight.
- If browser storage fails, a warning appears during the workout, and unreadable snapshots are backed up before replacement. One damaged past workout is repaired or left out without closing the log to the others. A missing or unreadable Gym is restored from the phone's own cache at launch, under anything logged since.

### Look

On phones, Gym uses the training green as its accent (lime on dark, evergreen on light) with readable on-accent text, so primary actions never look disabled. Text colors, History metadata and the post-finish Undo use theme tokens and stay readable in dark mode. On desktop, Gym's scroll container owns the top inset, so the fixed Gym tabs never cover Routines or History headings.

### Lock with Face ID

An option in Settings for Josh, Joel and Arav (`profile-lock-settings.tsx`; rules and limits in [PROFILE_LOCK.md](PROFILE_LOCK.md)). Nobody has to sign in, and with it off nothing changes.

- **Turning it on:** Face ID, then a recovery code shown once, whose last four characters are typed back. It starts three days later. Until then every device using that profile shows a banner with **That’s me** and **Stop it**. Only a device that has had the profile for two weeks can begin; using only To Do is enough. If a lock is stopped, the other devices say so once, and a device that set one up says when the waiting lock isn’t its own.
- **Locked:** a device that hasn't unlocked opens as always from what it saved. Its sync label says **Unlock to sync**, and tapping it asks for Face ID. Changes wait and are sent after unlocking. A device with nothing saved says the list is locked, never that it is empty.
- **More devices:** the same passkey, a QR code from the browser, the link from **Use Pod on another device** (which then asks for Face ID when it is made), or the recovery code.
- **In Settings:** the signed-in devices and passkeys, **Add a passkey**, **New recovery code**, **Sign out here** (takes every saved copy of the list off this device; changes not sent yet stay) and **Turn off**.
- The suite, Pod stats and each device's private workspace aren't part of the lock.

## Chores and Tide

Chores supports **Simple** (default) and **Detailed** layouts via Settings → Gym and Chores:

- **Simple Chores (`simple-chores.tsx`):** shows **Yours** (your weekly/monthly rotation instances plus added shared chores) with **Add a chore**, **Just you** (private chores, see below), **Anyone** (unassigned added chores when non-empty), and collapsible **Roommates** lists. Tap a row to check/uncheck; hold (or click `⋯` on desktop) to check, edit, reassign (`I'll do it` / `Give to <roommate>`), remove for everyone, or share/remove private chores. If older private chores marked shared exist on this profile, a one-tap **Share** notice moves them into the shared suite list. No XP, points or Tide bar appear here.
- **Just you (`choresForToday` in `lib/todos/chore-model.ts`)** shows a private chore on the day it is due and until it is done, never before. Finishing it keeps it checked for the rest of the day; its next round waits folded under **Later** with the day it comes up. Checking one there does it early. Taking a chore back removes the round that finishing it added. The check and the next round are saved together, offline too, so there is always one next round and never two. One that waited says since when ("Since Sunday"), except daily ones: a missed day is over. **Add a chore → Just me** adds one, starting today, and holding one offers Edit, Do it tomorrow, Share with roommates and Remove. A tap shows at once and is saved after.
- **Detailed Chores (`roommates-view.tsx`):**
  - **Suite board** (`suite-chores-board.tsx`) first: Yours this week, Roommates, Suite this month and the current profile's weekly quest with an inline claim backed by the same XP event ID as Tide. Weekly assignments appear once, with separate progress counts for your group and your roommates. Reassignment moves the same chore between groups. Weekly rotation is 6 instances (one trash & recycling run plus vacuum, mop, shower, toilet/sink/mirror and common-area reset) and six monthly deep cleans, rotated evenly between Josh, Joel and Arav. Completing one posts chore XP to the shared ledger; undoing it reverses the XP.
  - **Added chores** (`simple-chores.tsx` with `addedOnly`): roommate-added shared chores alongside the rotation.
  - **Private chores** below (`chore-board.tsx`): compact capture (name and Add together, assignment and repeat on demand) and a flat capsule filter (Mine, Everyone, each roommate, Unassigned), never a dropdown. A new chore stays visible; if the filter would hide it, the board switches to Everyone after a successful save. A failed save keeps the draft and filter. A check made while another is saving waits its turn. Everything here is only on this profile, and the screen says so: chores marked shared sit under **To share later** until Simple shares them.
- **Shared added chores (`SharedChore`):** roommates can add shared chores (`Once`, `Daily`, `Weekly`, `Every 2 weeks`, `Monthly`) up to `SHARED_CHORE_LIMIT` (100) for themselves, a roommate, or Anyone. Sharing an existing chore keeps the original until the suite confirms the matching copy; a pending one finishes by itself once connected. A renamed original stays. An edit changes only the fields that were edited and never brings back a removed chore. A chore that was open stays open when its repeat changes. When the list is full, the form stays open and says so. Opened offline after weeks, the rotation still shows the current week and month. Added chores pay no XP so they never alter Tide or suite standings. Repeating chores reset automatically on the new `America/Chicago` day, Monday, two-week cycle or month; finished one-offs remain visible for the rest of the week.
- **Chore stickers** (`chore-stickers.tsx`): **Make a sticker** in a shared chore's hold menu, and **Stickers** at the end of Chores (Simple and Detailed), which lists them all. A sticker is a QR code for one rotation or added chore, or its link written to an NFC tag; private chores have none.
  - A sheet shows the code, **Copy link** with the steps for the free app NFC Tools, **Print** (12 to a Letter page, chosen by name) and **Turn off**. Printing does nothing in an installed iPhone app, so there the page goes to the share sheet, which has Print. Making, listing and turning off need a connection.
  - Scanning opens a small page in the phone's browser (iPhone links never open the installed app). The first time it asks **Who are you?**, and that name marks the chore done; later it is one **Mark done** button. Opening the page never changes anything, because previews, prefetching and reloaded tabs open it too.
  - It then says Done, with Undo for the person who did it; Already done, by whom, when and when it comes back; or Not saved yet, with a Try again that can't count twice. A renamed chore shows its new name. A removed chore or a sticker that is off says so.
- **Detailed Gym & Tide:** in Detailed layout, Gym shows the current profile's weekly quest, next suite trick, last session duration and saved exercise targets, and Whole suite / Just mine filter rotations independently of custom chores.
- **Tide** ([`ORCA.md`](./ORCA.md)) is the shared pet:
  - It follows passing fish, floats belly-up and sometimes splashes or leaps while awake. Brief showers dim the light. More opens the weekly recap, tricks, world, badges and crew. Drag anywhere and it follows, tap and it comes to be petted, and Ball and Trick play. None of it awards XP. The water follows the real hour, and Tide sleeps at night. Settings → Customize the look → Ocean motion stops the movement on this device.
  - The round **Extras** button has **Sounds** (soft clicks, whistles, splashes and a quiet sea) and **Rename**. Sounds are off until turned on there or in Settings, count for this device, play only on this screen, mix with other music and follow silent mode. On a phone it also has **Tilt the water**: the surface stays level as the phone tips, Tide leans, and a shake sends up bubbles. It is off until turned on, which is when iPhone asks for motion, and it is hidden when motion is reduced. Where AR works, **Tide in your room** opens Apple’s AR viewer with Tide swimming at its stage of growth.
  - Chores feed Tide (6 fish a week) and workouts train it (6 hoops a week). Both goals are always on screen.
  - Every weekly goal met adds to its home for good: ten things, from a kelp forest to a blue whale. The next one stays a surprise.
  - Opening it says once what roommates did since your last visit, or shows off what is new. A chore or workout that arrives while you watch plays at once. On other screens it plays as a toast ("+10 XP · You fed Tide · 1 of 6 fish"), once per device, with "N more while you were away".
  - **Week** has your level and quests to claim, **Tricks** the seven tricks and growth, **World** what you found, **Badges** yours, **Crew** everyone's XP and week. A finished quest can also be claimed without opening Week.
  - The share button makes a picture of Tide and the week for the group chat. It is made on the phone and uploaded nowhere by Pod.
  - Tide never gets sick, sad or dies, and missing days costs nothing. Growth only goes up.

## More screens

- **Tide:** opens Tide's screen, for a bar without its tab.
- **Campus hours** (`utd-hours-panel.tsx` inside `utd-hub.tsx`): see [Hours](#hours).
- **Settings** (`settings-view.tsx` + `settings-customize.tsx`):
  - One short screen: vibes, Appearance, then six rows (five for a visitor) that open in place, one at a time. Things that are set once sit inside a row.
  - **Vibe** (Pod, Sunday, Bubblegum, Varsity, Arcade, Quiet) sets color, lettering, corners and motion together. **Appearance:** Auto (Dallas sunrise and sunset, without location permission), System, Light or Dark.
  - **Customize the look:** color (Pod, `By tab`, Blue, Green, Purple, Orange, Pink, Teal or Ink), lettering (Round, Clean, Bookish, Typed or Poster, all already on the phone), corners (Soft, Extra round or Sharp), motion (Bouncy, Calm, Snappy or Off), text size, touch feedback, Ocean motion and Tide’s sounds (these three for this device only). Looks belong to a profile and sync with it.
  - **Tabs:** reorder, remove or add up to five tabs, the screen Pod opens on, and **Tide above Events and Dining** while Tide isn't a tab.
  - **Gym and Chores:** Simple or Detailed layouts, Workout split (`Upper / Lower`, `Push / Pull / Legs`, `All my workouts`) and Weights in (`Pounds`/`Kilograms`).
  - **Use Pod on another device:** a second device joins the same profile's private workspace with a single-use code. **Unlink** restores that device's separate data. **Link** and **Unlink** first send everything still waiting on the device, for up to 8 seconds. If something may be left they ask, with **Stay linked** or **Unlink anyway** (**Not now** or **Link anyway** when linking). What is left stays on the device and is sent when it uses that workspace again. A pairing link opens this row and says whose it is. **Link** then joins as that profile, also on a device that has never opened Pod. Opening the link alone chooses nobody.
  - **Lock with Face ID:** see [Lock with Face ID](#lock-with-face-id). A visitor doesn’t have it.
  - **Advanced** includes Offline access, Planning day, Time format, Outlook import, the calendar subscription feed, the private workspace key for the optional local Canvas bridge, Routines, and **Reset look, tabs and layouts**, which never touches workouts, chores or calendar.
    - The Canvas bridge displays explicitly unsubmitted dated Canvas assignments, quizzes and discussions as one-minute free calendar markers at their due times.
- **Touch feedback** is one opt-out, device-local setting. Stationary taps get short pulses. Swipes, scrolling, long presses and disabled controls never do. iPhones have no vibration for web apps, so there only finishing something clicks: a chore, a To Do task or a logged set (`touch-click.tsx`; any part of a chore row that checks it off). The button stays the only control, and scrolls, swipes, holds and VoiceOver work as without it. Devices that can do neither hide the setting.

### Pod stats

A page of Settings (`pod-stats.tsx`, view `stats`) for Josh, Joel and Arav alike. Josh uses it to decide what to polish and what to cut.

- It shows, for this week or the last four weeks: each person's most opened screens as bars with numbers, the days they used Pod, a few features they used, and what nobody has opened. That last list waits until counting is two weeks old, says since when, and names anyone who isn't counted.
- People stay in one fixed order, and bars are measured against that person's own top screen. No rankings, streaks, scores, or words about what someone didn't do.
- **What is counted:** a name from the fixed list in `lib/stats/pod-stats.ts`, a day and a number. Never anything typed, a time of day, how long, where, or which device, and nothing goes to another company.
- **Opening a screen** is defined once, in `lib/stats/visits.ts`: going to it and staying a second, or coming back to Pod after 30 minutes. Reloads, preloads, tabs passed on the way and abandoned swipes don't count. Petting Tide, Extras and changing the look count once per visit.
- **Open about it:** each person sees a note once, at the top of the next screen they open (never on Tide, never a popup). Nothing is counted for them until they tap it or open the page. It is remembered across their devices.
- **Count my screens** turns it off for that person on every device. **Delete my counts** deletes theirs for good, and late counts from their other phones are dropped.
- Guests, unknown profiles, the website, its demo and `/lab` are never counted.

## Motion

- The rules are under [Design language](#design-language); the parts are in [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md). Motion never delays a tap.
- Reduced motion on the phone, or **Motion: Off** in Settings, makes every change immediate.
- Destructive confirmations consume Escape before the editor beneath them can. While an action is pending, Escape does nothing.
- Interrupted sheet drags stay with the pointer that started them. A removed sheet never sends a late dismissal to a newer surface.

## The website

`/get` is what a browser sees first: what Pod is, a demo, and the icon to add. The installed app never shows it.

- **Who sees it:** in a browser, `/` without a query goes to `/get` on a phone, and on a computer that has never opened Pod. **Just look around** opens the app there and is remembered (`pod.front-door.v1`). Someone new gets the private `none` profile, never a roommate's, whichever link they open, and so does an installed app until **Who are you?** is answered. Devices with older saved data and no saved choice stay Josh's. The app calls someone new You, and Chores says the list belongs to a suite and offers to choose a name.
- **One page:** the words and the live app on the first screen, **What’s inside** (every screen, each opens in the demo), then the icon and **Add to Home Screen**. The page wears the vibe, in the icon’s own colors.
- **The demo** is the whole app at its real size, opened on Tide, with sample roommates (the visitor is Sam; Kai and Leo live there) and an in-memory server and storage. On a phone it comes up from the bottom of the first screen; **Try it**, or a tap on it, opens it to the whole screen with one quiet line above it, which says what to try, answers what was done, and leads to the next. The chevron or the phone’s Back closes it. On a computer it stands beside the words with a list of things to try, and **Computer** shows the same app in a wide window. Nothing in it is saved, and closing the page ends it.
- **What a visitor sees happen:** three fish are in this week, a roommate feeds Tide a few seconds after the demo opens, and the visitor’s two chores meet the goal, which brings Tide something new. Tide is awake at any hour. Events are the real public calendar, which the page loads and hands over; without it, and for dining, hours, workouts and tasks, the data is sample data.
- **Kept apart by the browser:** the demo’s page (`/get/demo`) has no origin, so no real storage, cookies or service worker, and its policy blocks every request (`next.config.ts`). It loads after the page is up, and only on a tap when someone is saving data. If it can’t load, the page says so and **Just look around** still opens Pod.
- **The icon:** picking a color or a style changes the whole page and the demo, lettering and corners included, and a vibe picked in the demo’s Settings changes the page and the icon. Each of the 18 icons has its own address (`/get/varsity-rings`) whose head carries that icon, its launch images and its manifest. **Add to Home Screen** loads that address before it shows the steps, because iPhone reads the icon from the page as it was loaded. Browsers that can install by themselves do so instead.
- **First launch of a new install:** it opens in the icon's color and takes on its vibe, unless the profile already has a look. Profiles opens immediately, before mounting a tab. The first choice opens the original link or the profile’s start tab in the same page. Switching away from a mounted profile still reloads to isolate pending writes.
- Both roads into the app are links; the page works without an account and asks for nothing.

## PWA startup and offline

- There are 18 Home Screen icons: the six vibes' colors, each as the word "pod" in linked rings, three rings or one ring (`src/lib/brand/mark.ts`). iPhone fixes a web app's icon when it is added, so the choice is made on the website, and an installed copy keeps its icon until it is removed and added again.
- The installed app draws under the iOS status bar, whose icons are white there; in the light theme the band behind them stays dark (`--status-tint`). Newer iPhone software can instead start the app below the status bar, report no safe area and blur the top of the page (WebKit bugs 301994 and 313800). `native-app-chrome-runtime.ts` detects that (`data-lifeos-letterbox`), the band is left out and the page keeps clear of the blur.
- The service worker serves the cached home shell immediately and refreshes it in the background. An uncached first launch uses the network. The saved version changes only after the page and its matching scripts and styles, including lazy tabs, are available offline. Other navigations are network-first.
- **Settings → Advanced → Offline access → Check now** checks this device’s saved app files and can finish an update. It leaves the open app and drafts alone. Reopen Pod to use a saved update. Offline access covers the app itself. Fresh menus, sync and other live data still need a connection.
- iOS shows a launch image for every iPhone size and icon color (`public/launch/`, `src/app/apple-startup-images.ts`): the first frame of the opening, which wears the icon's color too. Regenerate icons and launch images with `apps/web/scripts/generate-brand-images.mjs` after changing either.
- The opening appears only in the installed app on phones and tablets. Until navigation, preferences and the first screen's code are ready it stands still and matches the launch image exactly, with a 7-second limit; it never waits for the network's data.
  - Once per launch the word turns over, which reads the same, and in the same movement grows past you and dissolves into the app (0.38 seconds by default, following Motion). The word never comes to rest again, no part of it is seen over a screen, and the screen underneath is already laid out and stands still. Taps reach it as soon as it shows; a tap before that skips the rest. Only what loads afterwards arrives with motion.
  - A reload, such as after switching profiles, uses a short fade at the selected button press speed over the page's plain ground (`data-lifeos-launch`, set in `app/layout.tsx` before the first paint). Reduced motion goes straight to the app. A new install skips the animation and asks **Who are you?** first.
  - An event photo that is still loading shows plain ground. The icon of its kind is only for events without a photo or whose photo fails.
- If the server rejects a change made offline, a quiet bar above the screen says "1 change didn't save" and what it was, with **Retry** and **Discard**. It stays, on every screen except the full-screen workout and across reloads, until one of them clears it. Retry never undoes a newer edit: if the item was changed or deleted since, the old change is dropped. Discard waits for a connection. Shared To Do and the shared chores have their own queues and don't use this bar.
- If a screen can't load, usually because an update removed a file an open app still needs, "This screen didn't load" replaces the app with **Reload** and **Open Events**. Reload first has the service worker download the current version, which replaces the saved one only when complete. Nothing reloads by itself or clears saved data.
- Cached content shows first, then refreshes quietly. Don't add startup waterfalls or forced reloads.
- **There are no notifications:** no permission prompts, push, reminders or chore alerts. Only one-time cleanup of old push subscriptions and a delete-only Durable Object alarm hook remain.

## Retired: do not restore without an explicit product decision

Today, Inbox, Coordinator, Notes, Plan Day, the browser-assistant bridge or DOM relay, workspace-backup UI, alternate mobile navigation, the UTD shortcuts popup, notifications, separate Gym rest controls and rest alerts, the Google Doc–backed To Do, and the old `TodoView`/`TodoSurface` generations. Research documents in `docs/archive/` are background only.

## UI review checklist

Check every UI change at:

- **Sizes:** 320, 375, 390 and 430px portrait, 844×390 landscape, tablet (820px) and desktop (1440px).
- **Themes:** light and dark.
- **Modes:** Safari and installed PWA.
- **States:**
  - keyboard open
  - navigation away and back
  - long content
  - empty, error and offline states
  - reduced motion and reduced transparency

Run `npm run test:e2e` for the app feel, tap targets, To Do, Gym, Dining and Tide flows. Browser emulation, including that WebKit suite, does not prove Safari or standalone behavior. Say what was and wasn't checked on a device.

## Validation and delivery

See [`VALIDATION_AND_RELEASE.md`](./VALIDATION_AND_RELEASE.md).

- **CI:** GitHub Actions is not used. Run the local checks before merging.
- **Deploys:** Cloudflare Workers Builds deploys successful `main` pushes.
- **No manual deploys:** never dispatch workflows or deploy by hand without an explicit request.
- **Production claims:** verify the `Workers Builds: lifeos` check and the served revision before saying production is updated.
