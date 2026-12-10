# Current product contract

Current release: Josh, Joel and Arav share Calendar, Gym, Chores and Dining across phone and desktop. Yours this week leads the shared chore board. Calendar opens Upcoming for every profile, including old My Calendar links. Saved events remain intact. Roommates opens chores. Six weekly jobs rotate evenly (one trash run, vacuuming, mopping, shower, toilet and common-area reset), with six monthly deep cleans.

This file describes how LifeOS behaves **today**. It is the single current UX specification. Source code and tests decide what is true. When this file disagrees with them, fix this file.

Rules for editing this file:

- Describe the current behavior only. If a change replaces a behavior, **rewrite** the old statement instead of adding a new section that "supersedes" it.
- Record why and when a decision was made in [`DECISIONS.md`](./DECISIONS.md), not here.
- Keep each rule in one place. Phone material lives in [`LIQUID_GLASS.md`](./LIQUID_GLASS.md), storage and network in [`RUNTIME_DATA_FLOW.md`](./RUNTIME_DATA_FLOW.md), and persisted formats in [`STATE_COMPATIBILITY.md`](./STATE_COMPATIBILITY.md).

## Product shape

LifeOS is a personal scheduling, tasks, routines and campus companion. It is used mostly as an **installed iPhone PWA**. Desktop is a supported second surface with a sidebar, keyboard shortcuts and denser layouts.

Profiles: Josh, Joel and Arav. Each profile has its own workspace. The deliberate exceptions are Josh's To Do list (see [To Do](#to-do)) and the shared suite board (see [Roommates, More and Settings](#roommates-more-and-settings)), which is shared across all three profiles for suite chores and XP summaries only.

**Suite profiles (Josh, Joel and Arav)** get exactly four destinations — **Calendar** (Upcoming discovery only), **Gym**, **Chores** and **Dining**. Everything else is unreachable from the UI and from deep links or saved sessions: Week, To Do, More, Settings and Campus hours redirect to the closest basic destination (Upcoming, or Dining for Hours). A discreet avatar button in the dock/sidebar opens the Profiles switcher. Light/Dark/System appearance lives inside Profiles for basic profiles, since there is no Settings tab. All three profiles use this shell. Switching profiles retains the selected destination.

Settings → Calendar → Link devices lets a second device join the same profile’s private workspace with a single-use code. Returning to the original workspace restores that device’s separate data. Calendar edits refresh on return to the app and within a minute while both devices remain online and visible.

Deterministic domain commands and the scheduler own real commitments. Upcoming and AI discovery never write to the calendar by themselves.

## Design language

### Phone (installed PWA and Safari)

- One **iOS Liquid Glass** material owned by `app/styles/glass.css`. It includes a static accent-tinted backdrop per destination, translucent cards with a specular edge, capsule controls, the iOS system font and **34px plain large titles**. See [`LIQUID_GLASS.md`](./LIQUID_GLASS.md) for rules.
- Real blur (`backdrop-filter`) is only for floating chrome: the dock, Gym's tab bar and workout action bar, the To Do undo toast, and the Calendar create button. Scrolling cards never blur.
- Phone page titles have **no** four-tile LifeOS mark and **no** boxed accent-rail masthead. Pages are never flat pure black.
- Destination accents come from `foundation.css` in light and dark themes: blue Calendar/Upcoming, teal To Do, amber UTD/Dining, purple More/Settings. The active dock tab takes its destination's accent.
- `prefers-reduced-transparency` replaces every glass fill with an opaque surface and removes blur and the backdrop tint.
- Hierarchy is content-first. Use list rows and grouped cards, not dashboard walls or nested cards. Spend the first screenful on content, not controls, helper copy or decoration.

Calendar’s day schedule and week grid label timed events happening now and the next start today. Upcoming recommendations show a date tile, time and venue. The next timed discovery event within the selected week and filters is identified in For You.

Titles and sheet headings settle into place over 165 ms. Calendar view and Dining meal controls give brief press feedback. Reduced motion disables these effects.

### Desktop

- Sidebar navigation with subtle per-destination accent cues. Page headers keep the four-tile LifeOS title mark and an accent rail.
- Reading surfaces are centered at monitor widths. Wide layouts use extra columns where they help: Upcoming recommendations beside the weekly list, two-column Gym exercise cards, a denser More grid.
- Keyboard, hover and focus states are first-class. Desktop presentation lives in `desktop.css`, never in `glass.css`.

### Baseline for every surface

- **44px minimum hit targets** for persistent controls on phones. A target can look smaller if a pseudo-element extends the hit area.
- **16px text in inputs** on iPhone, so focusing doesn't zoom.
- Secondary phone labels at least about 11px. Don't solve density with unreadable type.
- Correct safe areas, light/dark themes, reduced motion and reduced transparency.
- Primary content never scrolls horizontally. Horizontal scrolling is only for intentional secondary rails, such as the To Do list picker and Hours quick access.
- Essential labels are never clipped mid-word. Long labels wrap.

## Navigation and shell

- **Phone dock:** Upcoming (`upcoming`), To Do (`todo`), Dining (`utd#dining`) and More (`more`).
  - The dock is a floating blurred glass capsule.
  - Each tab navigates on touch release, with no selected-tab animation delay.
  - Horizontal dock swipes and arrow/Home/End keyboard navigation work.
  - The Dining tab always selects the Dining section, even when another UTD section is showing.
  - Tapping the tab you're already on scrolls that screen back to the top, as on iOS. Tapping Upcoming from My Calendar, or More from Settings/Roommates, returns to that tab's root.
- **Basic dock (Joel/Arav):** Calendar (`upcoming`), Gym (`utd#gym`), Chores (`roommates`) and Dining (`utd#dining`), plus a discreet 44px profile-avatar button that opens Profiles. The My Calendar/Upcoming switch never renders for basic profiles, and there is no floating + or sidebar New item / `N` create action. Deep links and saved sessions that restore Week/To Do/More/Settings redirect to Upcoming; `#hours` lands on Dining. The policy owner is `lib/personalization/profile-access.ts` (`resolveRestrictedView`).
- **My Calendar** (`week`) is one tap away through the persistent My calendar / Upcoming switch above both surfaces. `?view=week` links still work.
- **More** has direct rows for Gym (`utd#gym`), Campus hours (`utd#hours`), Roommates, Settings and Profiles. There is no intermediate UTD shortcuts menu.
- **Desktop** has a sidebar with the same destinations, a **New item** action and the `N` shortcut.
- **Dock hiding:** the dock hides only for an open software keyboard, an editor, Profiles, full-screen Gym or another takeover. Full-screen Gym hides the dock only while Gym is the visible UTD destination. A hidden retained Gym never hides the dock on other screens.
- **Create button:** the floating create button exists **only** on My Calendar and Upcoming. It is a 54px circular control that opens a new event for the selected day. Never show a global + on To Do, UTD, Roommates, More or Settings. The Calendar header does not duplicate it. Basic profiles never show it (their Calendar is discovery-only).
- **Retained screens:**
  - `lifeos-workspace-views.tsx` mounts visited screens with React Activity and keeps their state.
  - Upcoming loads eagerly. Other screens lazy-load on first visit, and editors load when opened.
  - To Do and Dining bundles warm in the background only after **five quiet seconds** with no taps, typing or navigation (`lib/navigation/view-preload.ts`). A navigation touch starts its import immediately.
  - My Calendar preloads on switch intent. Upcoming never forces Week to load.
- **Dock switches are instant.** They have no fade or opacity animation, and scroll restoration is instant. The one exception on phones is the iOS push/pop for More → Settings or Roommates and back: the page slides in from the right over 360ms while the dock and backdrop stay still (View Transitions; `use-app-navigation.ts` and `mobile.css`). Reduced motion, desktop and browsers without View Transitions switch instantly. Installed-app edge-back moves the visible page, not a hidden retained one, and skips the push/pop animation.
- **Touch, not page:** on touch screens a long-press on controls, rows and headings doesn't select text or open the Copy / Look Up callout, and taps have no grey flash. Inputs, editors and Upcoming event descriptions stay selectable. `:hover` styles apply only on devices that really hover, so a tapped control never stays highlighted (guarded by `css-ownership-contract.test.ts`).
- **One `<main className="workspace">` landmark.** Retained destinations, including embedded To Do and Track, use sections and divs inside it. A skip link jumps straight to it.
- **First-use loading never drops a request:** More → Track, and Gym start/resume taps, are kept until the lazily loaded screen mounts, then run once.
- Secondary Roommates and Settings screens show an explicit back-to-More action on phones.
- Desktop Calendar keyboard commands yield to open dialogs. The `N` shortcut has one owner.
- **Profiles** is a fast switcher. On phones it is a full-screen modal: the dock and create button hide, focus is trapped, Escape closes it, and focus returns to the opener. Switching profiles reloads the app. Basic profiles also get a Light/Dark/System appearance control inside Profiles (there is no Settings tab for them).

## Upcoming and My Calendar

### Upcoming

Upcoming is **discovery, not commitment**. Nothing becomes a My Calendar event without an explicit Add. For all three suite profiles Upcoming is discovery-only: no floating +, no Add to My Calendar / Add anyway, and the hide-added filter is hidden. Schedule-fit checks still use that profile's own calendar.

**Modes**

- **For You** (default) answers "what should I pay attention to?" It shows three recommendations on phones and four on desktop, with Show more, then a short list of next events. Both skip events that have already ended. All events opens the Agenda.
- **Ongoing events:** feeds sometimes publish a recurring meeting as one span covering the term (more than seven days, e.g. Aug 27 → Dec 10). These are listed in an **Ongoing** section at the end of For You and Agenda, shown as "Through Dec 10". They are never drawn in Week, recommended, counted in the week total or checked for conflicts. Their sheet points to the official page and offers no single "Add to My Calendar". Real multi-day events (a two-day conference, a weekend hackathon) stay in the week.
- **Week** shows where events sit in time and what collides. Collision stacks are capped with +N overflow.
  - On screens 820px wide or narrower, the horizontal grid aligns to the shared selected date, including after week navigation. Ordinary resizes and re-renders don't override a manual day swipe.
  - Day headers support Left/Right/Home/End focus navigation. Activating a header opens that day.
- **Agenda** is the chronological list.

**Ranking**

1. Explicit AI priority (`must_attend`, then `high_value`).
2. Official Career, Engineering, Research, Innovation and Honors categories when AI metadata is missing.
3. Free time raises rank. A conflict lowers rank but does not hide a high-value event.

**Controls**

- The header subtitle is the week range and count (`Nov 15 – 21 · 12 events`).
- When nothing shows for the week, one empty state offers Reset filters (if filters or search are active) or Next week.
- Search, Free only and Filters share one 44px row, even on narrow phones. Category filters sit behind Filters, which exposes its expanded state.
- The search clear button is a separate accessible control.
- Events already added to My Calendar are hidden from discovery by default but never deleted.

**Schedule-fit checks**

- Checks use the actual My Calendar schedule.
- Loading and failure are distinct states, with a visible 44px retry in For You, Week and Agenda.
- Unknown availability is never labeled free. While checks are loading or unavailable, Free only is paused with an explanation and events stay visible.

**Failures and caching**

- A failed feed refresh shows a readable Retry events action. Raw errors are never shown, and an unavailable feed is never presented as "no events". Cached events stay visible.
- Optional AI discovery never blocks Refresh.
- After an Activity resume, event and availability results are reused for five minutes unless calendar data changed. Refresh always fetches.

**Shared week anchor**

- Upcoming shares the Calendar week anchor and week-start preference.
- Moving the Upcoming week moves the selected date before returning to Calendar.
- The Today marker updates at local midnight, including after an Activity resume.

### My Calendar

- Phone views are Schedule (default), Timeline and Month in one switch, with separate previous/Today/next controls.
  - Switching between Schedule and Timeline in the same week keeps the browsing date.
- Month:
  - Day cells have full-size tap targets and one dot per event (empty days have none), with a selected-day agenda below the grid.
  - Selecting a +more overflow stays in Month and moves focus to that day's full schedule.
- Keyboard focus:
  - Week day tabs support Left/Right/Home/End focus movement.
  - Month supports Left/Right (day), Up/Down (week) and Home/End.
  - Focus alone never changes the selected date.
- The phone Next Up card reads exact dates and timestamps from Calendar data, never from formatted header text. This keeps cross-year weeks and 12/24-hour displays correct.
- Date logic is IANA-timezone and DST aware. Test transitions, all-day events and week boundaries.
- Event and task changes go through validation and the proposal/apply flow where it is used. Event, task and routine editors share one base style for fields, choices and primary/secondary buttons. On desktop the composer is a stacked centered layout and routine sheets are centered modals.
- Planning preferences (planning-day start and end, week start, 12/24-hour display) are editable and persisted.

## To Do

### Document editor

Opening To Do starts a freeform document in the current private workspace. Write, rename, format, insert tables or checklists, find and replace, navigate headings, print, or download HTML or text. The page saves offline and merges concurrent edits across devices linked to the same workspace. On the first synced visit with saved tasks, the document imports the original section headings, task text, notes, due dates and checked state. Existing writing is preserved. The private document records the import once, so clearing it later is permanent. Document checkboxes are writing content. Calendar tasks and their deadlines stay available under File → Open task lists. More → Track still opens the tracker directly.

### Task lists (File menu)

- **Phone:**
  - A summary line under the title: `N open · N overdue · N due today`, or `All clear`.
  - A **flat, horizontally scrolling row of capsule buttons** for All, Personal, each class or list, and Completed. **Never a dropdown.**
  - Each list is one grouped glass card with a count, round checks, inset hairlines and a "+" entry line at its foot. A list with no open tasks collapses to one row (name and entry line).
  - The selected list scrolls into view.
  - Short phone landscape uses the same picker and targets as portrait.
- **Desktop:** a document-like checklist grouped by Personal and each class or list. Section counts sit beside the list name. Sidebar New task and `N` focus the selected list's inline entry instead of opening a second editor. The completed disclosure and advanced toolbar are desktop-only.

### Class pacing

- Each class card with open dated work shows one quiet line under its heading, for example `1 overdue · 2 due this week · ~2h left` or `2 due this week · next Fri`. It counts work due today through the next six days, leads with overdue work (shown in the overdue colour), and adds `~Nh left` only when tasks have estimates. Cards with nothing dated in that window show no line. Personal and custom lists never show it (`todoListPacing` in `simple-todo-model.ts`).

### Search

- One search field above the lists searches task titles, notes and due dates across the current view, including rows not yet rendered. It shows `N found` or `No matches`, and Clear resets it. A task being edited stays visible while the search changes.
- Long lists are virtualized: only rows near the viewport are mounted, so search, not in-page find, is how to reach a task far down a long list.

### Entry

- Each list has its own inline entry line. Enter saves. Shift+Enter allows multiline paste, which creates one task per line.
- On phones, an inline Add action appears only while a draft exists and shows "Adding…" while saving.
- Errors keep the unsaved text. After a partial failure, only the unsaved remainder is kept.
- Drafts are kept per list, because sections stay mounted while hidden by filtering.
- There is no global quick-add field, header Add button, modal composer or floating +.

### Tasks

- Tap a title to rename it. The checkbox toggles completion. The options sheet offers Move to list, details and Delete with Undo.
- High-priority tasks get a coral check ring. Overdue and due-today labels are colored and update at local midnight.
- An async save never refocuses a hidden composer after switching to another list, Completed or Track.

### Track

Track is embedded in To Do and follows the same 44px phone floor. A Track request from More waits until the lazy To Do screen mounts, then runs exactly once. Track dialogs trap focus, close on Escape and return focus to their opener. Reset today restores the earlier recurring completion baseline.

### Data rules

These are enforced in code. See the To Do section of root `AGENTS.md` for owners.

- Tasks without a list marker are Personal.
- Named personal lists use `personal:<encoded name>`.
- Unknown markers are never reassigned to Personal.
- Physical browser keys containing `shared-josh-todos` stay stable.

### Sync

Sync uses WebSocket updates plus a bounded 60-second HTTP reconciliation while the screen is visible. The offline queue and local caches are profile-scoped and recoverable.

### Josh's shared list

Josh's list automatically uses one shared Cloudflare workspace (`lifeos-shared-josh-todos-v1`) on every device, with no link or login.

- The Worker restores tasks from Josh's older per-device workspaces once per source without deleting the originals. Recovery failure never blocks the current list.
- Joel and Arav keep isolated workspaces.
- **Accepted security tradeoff:** anyone who can open LifeOS and pick Josh can read and change this list. Never extend this exception to Calendar or other profiles' To Do. The separate shared-suite exception (Roommates) covers suite chores and XP summaries only; it does not share Calendar, Gym details, or tasks.

## UTD: Dining, Hours and Gym

### General

- **Dining is the default UTD section.** Section URLs and per-section scroll positions are retained. all three suite profiles see only Gym and Dining here; `#hours` redirects to Dining and the Hours panel never mounts.
- Dining, Hours and Gym data fail independently. Dining never waits on Gym or campus status.
- NetID-only tools stay links. LifeOS never scrapes authenticated data.

### Dining (Dining Hall West)

- The menu is requested independently of open-status and campus-status fetches. A status failure never erases cached dishes.
- The cache is keyed by **location and day**:
  - A validated same-day saved menu (up to 24 hours old) paints immediately, and a refresh runs behind it. Normal freshness is 30 minutes.
  - Mismatched-day or malformed saved or provider payloads are rejected before they paint or overwrite a good cache.
  - Another date's dishes are never shown.
- Installed PWAs following Today advance to the new Dallas date at midnight or when the screen comes back. When browsing a future date, users can jump Back to today.
- A failed refresh keeps saved dishes on screen and offers a manual retry.
- Prepared-food stations come before condiments. Each dish is one line, with calories and diet tags on the right.
- The breakfast/lunch/dinner change restores the matching station collapse state. Sections the user chose manually survive ordinary same-meal refreshes.
- Phone search and dietary filters sit behind one 44px Search & filters control. Desktop keeps them visible. The zero-results state has the only filter reset. Unposted menus show one official-source link.

### Hours

- Search, place type, day and open/closed filters come before results.
- Open/closed filters follow live status and scheduled closures.
- Quick access is a horizontal rail, so search and results stay above the fold.
- Dining Hall West's row has a contextual View menu action.

### Gym

See the next section. Gym Home is a facility card with one full-width **Workout log** action. An active session appears first with a single Resume action, and routine Start buttons don't duplicate it.

## Gym

### Profiles and routines

- Sessions, logs, routines and targets are scoped to the selected profile.
- Joel's original Push/Pull/Legs program is a **read-only published reference** that every profile can view and copy, one routine or all three. Copies get fresh IDs and never link to Joel's data.
- Rec Center West templates are published the same way (`lib/gym/rec-center-west-program.ts`): West Dumbbell Full-Body, West Push/Pull/Legs and West Cardio + Core use only dumbbells, bodyweight, RCW cardio machines and courts — never barbell-rack or plate-loaded-machine dependent. Court sports (badminton, volleyball, basketball) are library cardio exercises.
- New Joel profiles start with that program. Only untouched legacy Joel defaults with no history migrate automatically. An intentionally empty routine list stays empty.
- Routines has My workouts / Joel's program switching. Personal workouts open a dedicated editor for renaming, reordering, adding and removing exercises and editing set and rep targets. The editor autosaves, and a failed save shows a warning without losing the editor.

### Home

On phones, Home has one primary training action, an optional empty-workout action, quiet routine rows and a seven-day training rhythm. The rhythm comes from actual completed sessions, with no synthetic streaks or goals. Gym's own tab bar is the only route to Routines and History. Desktop Home uses two columns. Home also carries a Rec Center West facility card (next to Dining Hall West; cardio space, free weights, multipurpose room, badminton/volleyball courts) with one-tap Copy for each West routine.

### Active workout

- **Progress and navigation:** progress shows completed/total sets with one Next exercise jump. The phone action dock (Add exercise / Finish workout) moves aside for the keyboard.
- **Starting a routine:** a prescribed routine creates its exact working-set count and shows its rep targets. Prefill uses completed historical performances only, looking past unfinished sessions.
- **Logging sets:**
  - A strength set needs reps.
  - A cardio interval needs a duration and can also log distance, incline and calories. Cardio durations keep second-level precision and round-trip exactly.
  - Enter logs a set and moves to the next one. If validation fails, focus stays on the set.
  - Enter and swipe Done never un-complete a set. Only the checkmark toggles completion.
  - Editing a completed set keeps it complete while its values stay valid.
- **Undo:** deleted sets can be restored during the workout.
- **Finishing:**
  - An empty workout can't be finished.
  - A partial finish needs confirmation.
  - Repeated Finish taps save the session only once.
  - The saved workout can be undone from History.
  - **Suite XP:** finishing posts one XP summary to the shared suite ledger (40 base + 5 per completed working set capped at +30, cardio-only 25, +15 once for a new PR) with a +XP toast. Undoing or deleting posts a matching reversal; restoring re-posts. Only the summary is shared — exercises, sets and weights stay in the private profile Gym.
- **Removed:** there are no rest countdowns, rest dock, rest selection or rest vibration. Old `restSeconds`/`restEndsAt` fields stay readable.
- **Weights and clock:** rapid +5/−5 taps accumulate against the latest state. The focused set also shows an always-visible 44px stepper row (`−small −big Previous +big +small Plates`); press-and-hold repeats with accelerating ticks and a haptic per change, tap Previous fills the previous weight/reps, and the existing select-on-focus, Enter-advance and plate calculator stay. The focused card lifts and the completed check pops; reduced motion disables lift/pop. The workout clock keeps running in background tabs and its minute label updates at the real minute boundary, without re-rendering every exercise card each second.

### History, progress and recovery

- Completed workouts can be edited in place, deleted with Undo and repeated from their snapshot.
- Progress shows per-exercise trends of valid completed working-set best weight and volume. Warmups, incomplete sets and cardio are excluded.
- Profile-tagged JSON export and import work only into the **same** profile. Imports merge by workout ID and keep both conflicting copies with stable recovery IDs.
- **Sync conflicts:**
  - Cloud writes never overwrite a newer version from another device.
  - A conflict offers Merge Gym changes, keeping server and device snapshots. Divergent routines become separate recovery copies. Competing active workouts become resumable recovery drafts.
  - Weights are normalized to the cloud unit before merging.
  - Cloud hydration never overwrites edits made while a request was in flight.
- If browser storage fails, a warning appears during the workout, and unreadable snapshots are backed up before replacement.

### Look

On phones, Gym uses the training green as its accent (lime on dark, evergreen on light) with readable on-accent text, so primary actions never look disabled. Text colors, History metadata and the post-finish Undo use theme tokens and stay readable in dark mode. On desktop, Gym's scroll container owns the top inset, so the fixed Gym tabs never cover Routines or History headings.

## Roommates, More and Settings

- **Roommates:**
  - **Suite board (all profiles):** sits above the custom chore board in the Chores tab. Weekly rotation is 6 instances (one trash & recycling run plus vacuum, mop, shower, toilet/sink/mirror and common-area reset) and monthly is 6 deep cleans (couch, fridge, shared surfaces, bathroom, dust, windows/mirrors). Assignment rotates deterministically (`lib/suite/suite-model.ts`): everyone gets 2 weekly and 2 monthly instances, and over any 3 periods everyone has done every chore. Manual swaps are allowed; whoever completes an instance earns its XP, labelled e.g. "Joel's · done by Arav", and uncompleting posts a reversal. XP, levels, 12 badges, forgiving weekly streaks (gym: 2+ workouts/week; chores: all assigned done; current week can't break you, one missed week is frozen) and weekly quests feed one suite leaderboard (This Week / All-Time, chore-vs-gym split). Reward moments (+XP float, level/badge toasts) appear at completion and respect reduced motion. Existing custom per-profile chores stay as a separate section below the suite board.
  - **Basic profiles:** this destination is titled "Chores" and shows only the suite board plus the signed-in profile's own custom chores — no Calendars compare, no back-to-More.
  - Chores and calendar comparison (Josh/full profiles).
  - Chore capture is compact: the name and Add sit together, and assignment and repeat expand on demand.
  - The roommate filter (Mine, Everyone, each roommate, Unassigned) is a row of flat capsules on every width, never a dropdown.
  - A newly created chore stays visible. If the current roommate filter would hide it, the board switches to Everyone after a successful save. A failed save keeps the draft and filter.
  - Comparison never labels a stale or unverified schedule as free. It says "Checking" until the request resolves.
- **More:** compact destination rows with a press highlight. Phone rows omit subtitles. Optional install help lives here.
- **Settings:** Appearance, Routines, planning preferences, and Calendar (subscription feed create/copy/regenerate/disable, ICS import, and a private workspace key for pairing the optional local Canvas bridge).
  - The Canvas bridge displays explicitly unsubmitted dated Canvas assignments, quizzes and discussions as one-minute free calendar markers at their due times. It skips announcements and calendar events, updates changed deadlines, and removes its own markers on explicit submitted/graded status; an absent item or a failed fetch never implies completion. It runs on the user's computer and must be configured separately.
  - Auto appearance follows Dallas/UTD sunrise and sunset without location permission. Light, Dark and System are manual choices.
  - The sticky section nav (To Do, Appearance, Routines, Calendar) highlights the section currently being read as the page scrolls.
- **Touch feedback** is one opt-out, device-local setting. Stationary taps get short pulses. Swipes, scrolling, long presses and disabled controls never do. Unsupported devices fall back silently to CSS press states.

## Motion

- Content segmented controls, More rows, Settings choices and action buttons ease color and background changes over 100–160ms. Motion never moves layout and never applies to the dock or sidebar.
- `ModalSheet` dialogs fade in over 160ms, opacity only.
- Reduced motion makes every change immediate.
- Destructive confirmations consume Escape before the editor beneath them can. While an action is pending, Escape does nothing.
- Interrupted sheet drags stay with the pointer that started them. A removed sheet never sends a late dismissal to a newer surface.

## PWA startup and offline

- The service worker serves the cached home shell immediately and refreshes it in the background. An uncached first launch uses the network. Other navigations are network-first.
- iOS shows a launch image matching the in-app splash for every iPhone size, in light and dark (`public/launch/`, `src/app/apple-startup-images.ts`). Regenerate it with `apps/web/scripts/generate-launch-images.mjs` after changing the splash.
- A minimal splash appears only in installed mobile and tablet standalone mode.
  - It clears as soon as navigation is restored, including when cached data is shown.
  - It has no artificial minimum and fails open after seven seconds.
  - It respects reduced motion.
- Cached content shows first, then refreshes quietly. Don't add startup waterfalls or forced reloads.
- **There are no notifications:** no permission prompts, push, reminders or chore alerts. Only one-time cleanup of old push subscriptions and a delete-only Durable Object alarm hook remain.

## Retired: do not restore without an explicit product decision

Today, Inbox, Coordinator, Notes, Plan Day, the browser-assistant bridge or DOM relay, workspace-backup UI, alternate mobile navigation, the UTD shortcuts popup, notifications, Gym rest timers, the Google Doc–backed To Do, and the old `TodoView`/`TodoSurface` generations. Research documents in `docs/archive/` are background only.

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

Run `npm run test:e2e` for To Do, Gym and Dining flows. Browser emulation, including that WebKit suite, does not prove Safari or standalone behavior. Say what was and wasn't checked on a device.

## Validation and delivery

See [`VALIDATION_AND_RELEASE.md`](./VALIDATION_AND_RELEASE.md).

- **CI:** GitHub Actions `validate` runs on pull requests to `main`, not on post-merge pushes.
- **Deploys:** Cloudflare Workers Builds deploys successful `main` pushes.
- **No manual deploys:** never dispatch workflows or deploy by hand without an explicit request.
- **Production claims:** verify the `Workers Builds: lifeos` check and the served revision before saying production is updated.
