# Current product and UI contracts

Snapshot: 2026-10-14. This document describes current LifeOS behavior; see source and tests for exact implementation.

## Navigation

- Installed-mobile sheet drags keep the initiating pointer in control. A new drag cancels its prior settle/dismiss callback, interrupted capture snaps back, and animations read the current reduced-motion preference. Removed sheets cannot send delayed dismissal actions to a newer surface. Rapid UTD section switches cancel both scroll-restoration animation frames.

- Core navigation destinations: Calendar (defaults to `upcoming`), `todo`, `utd`, `more`. My Calendar (`week`) remains one tap away in the Calendar content switch and direct `?view=week` links still work. Roommates is reached from More; Settings remains secondary.
- Upcoming loads eagerly as the default Calendar screen on phones and desktops; My Calendar and other secondary screens load on demand. To Do and UTD bundles warm only after five seconds without taps, keyboard input, or navigation (separately, with browser idle priority when available), not during initial render or an active tab switch. When a secondary page is requested sooner its navigation touch still initiates the normal import immediately. My Calendar preloads on switch intent. The main Calendar dock never forces Week to load. Editors load when opened. Visited views retain their state.
- `navigation.tsx` defines the nav IDs; `use-app-navigation.ts` is the URL/history owner; `lifeos-workspace-views.tsx` mounts retained screens using React Activity, lazy-loading secondary workspaces. A stable navigation handler and memoized retained views avoid recalculating Calendar, Upcoming and To Do content on unrelated tab taps. The Week view snapshot is reused until events/tasks change; both Calendar models cache expensive layout/filter derivations. Independent view state and live task updates must still invalidate the relevant view. React Activity resumes are not treated as automatic data invalidation: Upcoming reuses recent event/availability results for five minutes unless underlying calendar data changes; explicit Refresh still fetches immediately.
- In installed mobile mode, bottom tab bar remains visible unless an editor, keyboard, gym full-screen surface or other explicit takeover requires it to hide. Touch-safe, readable, no accidental horizontal overflow. A **single tap** on UTD immediately opens three compact floating choices above the dock: Gym, Hours, Dining. This is the default action, including while UTD is active: tap UTD again to dismiss, or select a choice to navigate directly to that UTD section. There is no special long-press or double-tap trigger. Mouse click and keyboard activation of the UTD button open the same menu; keyboard activation focuses the first shortcut, arrow keys and Home/End move between options, Escape returns focus to UTD, and moving focus outside closes the popup. In short viewports the popup places itself where it fits. Tapping elsewhere dismisses it; all other primary tabs navigate immediately.
- Profiles is intentionally a fast profile switcher. On phones it is a true full-screen modal takeover: the dock and floating create action are hidden while open, keyboard focus moves inside and remains trapped, Escape closes it, and focus returns to the opener. Calendar subscription creation, copying, regeneration and disable controls live in Settings → Calendar instead of the Profiles takeover.
- On phones, in both Safari tabs and installed PWA mode, an open software keyboard hides the bottom dock so text inputs remain unobstructed. More uses compact, touch-safe destination rows with short descriptive subtitles; the Calendar's persistent Upcoming switch is the sole in-app entry point for Upcoming events, rather than duplicating that entry in More.
- Desktop has a sidebar and `N` shortcut for creation. The **global mobile floating + only exists in Calendar/Upcoming** and is the single primary create affordance on phone; the Calendar header does not duplicate it. No generic global + on other views.

The app shell owns one primary `<main className="workspace">` landmark. Retained destination components use sections/divs internally so landmark semantics do not change between tabs.

## Touch feedback

- One opt-out, device-local preference (Settings → Appearance → Touch feedback) gates subtle feedback on supported touch hardware; no login, sync, startup request or extra navigation delay.
- Stationary taps on interactive controls use short pulses, with slightly more distinct signals for task completion. Primary navigation taps and swipes, UTD shortcut activation, and Gym's workout actions use intentional feedback without double-firing.
- Gesture cancellation, scrolling, long-press navigation and disabled controls never trigger generic tap haptics. Unsupported iPhone/Safari/browser combinations silently fall back to immediate CSS press states. No audio fallback; never promise programmable iOS vibrations.

Content-level segmented selections in Roommates and Settings fade between their selected, hover, and idle colors over 140ms on mobile and desktop. This changes only background, text color, and shadow, never layout or position. Reduced-motion users get immediate state changes. The primary bottom navigation bar is explicitly excluded from this motion treatment.

Shared workspace action buttons now soften hover background and border changes over 130ms, with a brief 100ms opacity response on press. Disabled actions do not animate or show press feedback; reduced-motion preferences remove these transitions. This treatment is scoped to `.workspace .lifeos-action` and never targets the bottom navigation dock or desktop sidebar.

Settings → Appearance choices soften selected and hover colors over 120ms, with a slight press response only when motion is allowed. Reduced-motion users see immediate changes. This is scoped to the appearance picker and does not affect the bottom navigation bar.
Settings → Routines action buttons now soften press and hover colors over 120ms, while routine active/inactive status and dimming ease over 140ms. The feedback is scoped to routine content controls, introduces no layout movement, and is immediate for reduced-motion users; the bottom navigation is unchanged.

More destination rows show an immediate, theme-aware press highlight on mobile and desktop. Their trailing chevrons move 2px on press or fine-pointer hover only when motion is allowed, without changing row geometry. This feedback is limited to More content and never targets the bottom navigation bar.

## Mobile density and hierarchy (October 2026)

- Narrow-screen content shares a 12px side gutter, a consistent 25px main title and tighter, 9px header separation. Sections use short, even gaps instead of stacking oversized cards; typography remains readable with generous line-height.
- Upcoming event rows and controls, To Do document groups, campus Gym/Hours headings, More destination rows, and Settings sections share a compact visual rhythm. Important status text and secondary labels remain visible, not hidden merely to save space.
- Keep **44px minimum interactive targets**, **16px mobile text inputs**, keyboard/safe-area support, light/dark contrast, and natural wrapping for long labels. The existing mobile bottom navigation, its sizes and behavior must not change as part of density work.

Mobile color is applied only within content surfaces: blue Calendar controls and floating event creation, teal To Do selection/completion, amber campus selection, and small purple/multicolor More/Settings cues. These semantic accents have light and dark variants and preserve readable text, the flat To Do menu, 44px touch targets, instant screen changes, and the original bottom navigation entirely unchanged. The floating Calendar create control is an opaque, circular 54px action with visible keyboard focus. Content segmented controls use opaque raised surfaces rather than persistent blurs, leaving the bottom navigation's glass appearance unchanged.

## Calendar and Upcoming

The Calendar/Upcoming content switch softens its selected and hover colors over 140ms and provides brief 100ms press feedback on phones and desktop. Upcoming is the default every time the main Calendar tab is selected, while deliberate My Calendar links and switches remain available. On phones the Upcoming heading, date controls and filters adapt from 320px upward without clipping. Whole mobile pages switch without fade/opacity animation to avoid expensive full-surface compositing; Upcoming filter panels and touch controls retain restrained feedback. Reduced-motion users get immediate changes. None of these animations target the primary or bottom navigation.

- Phone browser and installed PWA use the same 44px interaction floor for Upcoming tabs, week navigation, search clearing and filter controls; standalone-only CSS is reserved for material/safe-area differences.
- Upcoming search has a persistent accessible name; Free only and category filters expose their selected state, and the Filters disclosure exposes its expanded state to screen readers without altering its appearance.
- Deterministic scheduling; event/task detail changes must respect validation and proposal/apply flow where used.
- Avoid restoring retired Today, Plan Day, alternate Calendar UIs, Inbox or a hidden DOM relay.
- Calendar retains week/date state and supports direct event creation; Upcoming is discovery, not automatic calendar mutation. Adding an external event requires user action.
- A single persistent My calendar / Upcoming navigation switch lives above both retained surfaces. Upcoming shares the Calendar week anchor and week-start preference, and moving its week synchronizes the selected date before returning to Calendar. Upcoming recommendations use equal-sized desktop cards and compact event rows on phones; extraneous AI-ranking chrome and mobile metric tiles are not shown.
- Upcoming Week aligns its horizontal grid to the shared selected date on narrow screens (820px and below), including after week navigation or a desktop-to-narrow breakpoint change. Ordinary viewport resizes and unrelated rerenders do not override manual day swipes. Desktop positioning stays unchanged. Day headers and event buttons expose full dates and useful event context to assistive technology; today is marked as the current date.
- Date handling needs IANA timezone/DST awareness; test transitions, all-day and week boundaries.
- On phones Calendar uses one direct Schedule/Timeline/Month switch and separate previous/Today/next controls. Switching between Schedule and Timeline in the same week does not reset the browsing date. Month day cells have full-size taps, concise dots, and a selected-day agenda below the grid; selecting a +more overflow stays in Month view and moves focus to the complete selected-day schedule, respecting reduced motion. Event/task actions continue to use their existing detail handlers. The mobile Next Up card reads exact local dates and event timestamps from Calendar elements rather than inferring dates from header text or parsing formatted times, so cross-year weeks and 12/24-hour display settings stay accurate.

## Desktop To Do

- The desktop To Do view is a document-like checklist organized by Personal and each class/list. An empty, borderless checklist line under each section accepts typing directly; Enter saves it as a task in that list, Shift+Enter allows multiline paste, and errors keep unsaved text. No global quick-add box, external Google Doc link, or read-only task archive. The sidebar's **New task** action and `N` shortcut focus the selected list's inline entry. Lists and existing synced/offline tasks stay editable.

## Mobile To Do: document, not dashboard

- Each class/list has its own plain editable checklist line directly under its tasks; tapping it brings up the keyboard. A compact inline **Add** action appears only when the line has a task draft, giving touch users an alternative to Enter; it shows a disabled **Adding…** state during submission and disappears after saving. From Completed or Track, contextual New task returns to the selected list's inline entry. No separate modal, global quick-add field, header Add task button, or floating plus is added.
- Flat horizontal menu of **buttons**, including All, Personal, class/list entries and Completed; **no dropdown navigation**.
- The embedded Track surface follows the same phone control floor as the rest of LifeOS: filters, add/reset actions, steppers, done controls, dialog actions and close buttons are at least 44px regardless of whether Track is reached through To Do or another retained surface.
- Section-specific inline entry uses the existing task queue and list markers. Enter saves, Shift+Enter allows multiline, errors retain unsaved input, and filtering lists preserves separate unsent drafts by keeping sections mounted.
- Tasks appear as plain editable checklists with minimal chrome. Tap text to rename; checkbox toggles completion; secondary options open task details.
- Completed is a menu destination on mobile, not an expandable dropdown; desktop continues to support advanced toolbar and completed disclosure.
- Existing list markers, task ordering, profile-scoped storage and offline queue must survive UI changes. Do not convert unknown task markers to Personal. Live To Do uses WebSocket updates plus a bounded 60-second HTTP reconciliation while visible; Josh's devices intentionally share one original server workspace, while Joel/Arav retain isolated workspaces.

- Josh’s To Do automatically uses the original shared Cloudflare list (`lifeos-shared-josh-todos-v1`) on every device, with no link or login. Joel/Arav keep independent workspace-scoped To Do lists. The Worker automatically and once-per-source restores tasks from Josh’s newer device-specific workspaces on HTTP/WebSocket access before serving the shared list, retaining those old workspaces and handling divergent task IDs without overwrites. Offline queue and local caches stay recoverable. **Security tradeoff explicitly accepted:** anyone with access to LifeOS who selects Josh can access and modify that shared list; this is not an authenticated private list.

## Mobile density and LifeOS identity (October 2026)

- Phone page headings use a compact four-tile LifeOS mark and subtly tinted accent rails, without altering the primary bottom navigation.
- Upcoming fits search, Free only and Filters **on one 44px row**, including narrow phones; screen-reader labels convey icon-only controls. Week strips are 52px instead of about 60px, with tighter agenda and event rows.
- To Do stays a flat, synchronized per-list document with 44px task targets and task-count headings. More list entries and UTD dining items use less vertical padding.

## Reducing mobile information overload (October 2026)

- Upcoming For You initially shows **two** top recommendations and **three** additional events on phones. Show more expands all recommendations; All events opens the full agenda. Desktop retains full lists. Details such as recommendation rationales remain available in an event's detail sheet.
- Dining Hall West shows its selected meal and actual stations first. Phone search and dietary filters are behind one clearly labeled, 44px Search & filters control with expanded state. Filtered results remain labeled, and users can clear filters; desktop keeps the tools visible.
- To Do phone list tabs omit repetitive per-list counts (task counts remain beside section headings); More destinations omit their secondary subtitles on phones. The primary dock, sync, task and menu data, date navigation, and accessibility minimum target sizes remain unchanged.

## UTD

- UTD section switching happens in the shared UTD navigation popup (Gym, Hours, Dining); the UTD page omits the redundant page title and does not repeat these controls. **Dining is the default**. Section URLs and per-section scroll are retained. Do not preload unrelated Gym for Dining.
- Phone Hours keeps persistent actions at least 44px, avoids sub-11px persistent labels, and uses a horizontal quick-access rail so search/filter/schedule content stays above the fold instead of becoming a two-column shortcut dashboard. The redundant DHW menu shortcut is omitted because UTD navigation already exposes Dining; a contextual View menu action remains on the Dining Hall West row.
- Dining Hall West menu is queried independently of open-status and campus-status fetches; a status failure must not erase cached dishes.
- Cache is keyed by **location and day**. Display same-day saved menu immediately (stale up to 24 hours), fetch fresh results behind it; 30 minutes remains normal freshness. Switching dates never paints dishes from another date.
- Prefer actual meal stations before condiments, compact rows and readable period/filter controls. Keep the official menu link as fallback. The zero-results state provides the sole filter reset, and unavailable/unposted menu states provide a single official-source link rather than repeating one in the footer.
- External UTD data are informational and can fail independently. NetID-only tools remain links, not scraped authenticated data.

## Gym mobile training identity (October 2026)

- Gym Home favors one energetic, high-contrast training launch card over a dashboard of summary tiles. Its accent is electric-lime on deep evergreen, with no blur, looping animation or additional dependencies. The main launch and quick empty-session paths still use their original callbacks.
- The Home summary shows a seven-day, read-only training rhythm derived from actual completed session timestamps; no assumed goal, synthetic streak or saved-metric mutation. The other desktop totals move out of the phone Home hierarchy. On phones, routine rows are closer together and hide redundant descriptions/badges, while all start/edit buttons remain accessible. Recent workout actions stay in History; the old Home recent activity is hidden only on phones.
- During a workout, the phone progress control emphasizes completed/total sets and actual percentage with a single Next exercise jump, and hides redundant passive metadata. All set-input hit targets, discard confirmation, recovery, the session action dock, workout history, and Gym's own bottom tabs remain unchanged. The **LifeOS global bottom dock remains entirely unchanged**.

## Gym session experience

- Gym is a shared component across Josh, Joel and Arav profile workspaces; workout sessions, logs, custom routines and personal targets remain scoped to the selected profile. An explicitly published, **read-only reference** of Joel's original Push/Pull/Legs/Abs sheet (not his live routine edits or logs) is viewable from every Gym profile. Users may copy any routine or all three into their own profile using fresh routine IDs. Their local copies are independently editable and do not change Joel's data.
- New Joel Gym profiles start with the original three routines in sheet order: six exercises each with their exact prescribed sets and rep ranges. Only untouched legacy Joel defaults with no workout history or active workout migrate automatically; edited and established states are preserved. Routine editors support exercise addition/removal/reordering, workout addition/removal/reordering, and set/min-max rep targets. Starting a prescribed routine creates the specified number of working sets and displays its rep targets; existing logs retain their recorded sets.
- In the UTD Gym view, an active session is shown before routine cards, with completed and total sets and a single clear Resume action. While a session is active, the facility shortcut and per-routine Start controls do not duplicate Resume; routines remain informational until the session ends. Otherwise, the workout log shortcut and per-routine Start controls remain available.
- A workout session shows set completion progress and a one-tap jump to the next unfinished exercise, with an explicit empty-workout hint. Finishing, discarding, and copying previous sets retain their behavior. **Rest countdowns and rest controls are removed** by request; old persisted rest metadata remains readable for compatibility.
- On phones, persistent Gym controls—including close/finish, set inputs, previous/add-set actions, routine/history actions, modal close buttons and cardio inputs—keep a 44px minimum hit target, while keyboard/safe-area rules still apply. When Enter is used to log a strength set, validation failures keep focus on that set so users can correct missing reps instead of jumping to the next input; successful logging retains the existing next-set keyboard flow. On wide desktops, exercise cards use a two-column layout; routine launch recommendations remain informational and use profile-local history.
- On phones, active sessions have a bottom Add exercise / Finish workout action dock that moves out of the way for the software keyboard. Set counts are visible in exercise headers. Gym Home prioritizes the recommended routine, the Routines view puts personal editable routines before Joel’s reference program, and the exercise picker offers muscle-group filters. These are presentation changes only: workout/session IDs, profile separation, logging, and sync formats remain unchanged.
- Gym Routines has immediate My workouts / Joel's program switching. A personal workout opens a dedicated editor for renaming, reordering, adding/removing exercises and editing set and rep targets; edits retain the existing autosave and profile-scoped persistence. Joel’s published program can be browsed directly from Gym Home and copied individually or in full. Copying one template opens its personal editable workout; copying all three shows the My workouts list and a confirmation so every imported routine is visible. Copies never link to live Joel history. Workout History offers a direct Edit action, while backup/recovery stays available in a collapsed disclosure.

## Gym session recovery and UI reliability (October 2026)

- Rest countdown, rest dock, routine rest selection and automatic rest vibration are removed; old `restSeconds` and `restEndsAt` fields remain compatible but no new rest countdown is started.
- Deleted sets can be restored within the current active workout. Completion checkmarks remain visible before finishing, with 44px mobile touch targets. Desktop Home uses a two-column layout.
- Gym History provides profile-tagged JSON backup export and explicit import. Import requires the **same** selected profile, merges history by workout ID, keeps both conflicting copies with stable recovery IDs, and does not overwrite another profile. For Joel's session on another device, select Joel there, export, then select Joel on this device and import. Neither GitHub nor a new installation can discover an unknown old workspace automatically.
- A Gym sync conflict offers an explicit Merge Gym changes action, preserving server and device snapshots. Divergent same-ID routines become separately editable recovery copies, and competing active workouts remain unfinished recovery drafts that can be resumed from Gym Home after the active workout ends. Recoveries normalize weights to the cloud snapshot's unit before merging. Prescribed sets always start as working sets, even if older logs contained warmups or drops. Failed routine autosaves display a warning without discarding the editor state. Cloud hydration does not overwrite edits made while network requests were in flight. Completed history edits require valid reps or cardio duration.
- Removing all routines is respected; an intentionally empty routine list does not silently restore defaults.

## Gym usability and conflict safety (October 2026)

- Gym Home uses one primary training action, an optional empty workout secondary action, quiet routine rows and a compact summary rather than nested dashboard cards. The persistent Gym navigation is the single route to Routines and History; redundant Manage and History links in Home section headings are omitted. The active session uses a clear Finish workout control and theme-consistent surfaces on phone and desktop; desktop Home uses its current markup, not retired quick-workout selectors.
- Completed Gym History workouts can be corrected in place (name, notes, weight/reps or cardio duration/distance, and set completion). Numeric edits preserve unfinished decimal text on phones, and the keyboard Done key dismisses input without prematurely saving the form. Deletions have an explicit Undo action; neither action silently resets workout IDs or other profiles.
- Progress includes a per-exercise chronological trend for valid completed working-set best weight and total volume. Incomplete, warmup and cardio entries do not inflate strength charts.
- Gym cloud writes no longer automatically overwrite another device's newer version on a revision conflict. Pending local changes and server conflict snapshots remain recoverable, and the Gym UI warns users about unresolved conflicting changes. Existing profile/workspace scope is unchanged. Linking independent device workspaces without authentication is not part of this change.

## Gym audit fixes (October 2026)

- Workout duration keeps updating during all active sessions, not just rest periods; background tabs recompute elapsed time when visible.
- Completing a strength set requires reps; cardio intervals log minutes, distance, incline and calories and require duration. Routine starts recover recent completed set counts and targets.
- Finishing an empty workout is blocked, partial completion requires explicit confirmation, and the newly saved workout can be undone from History. A cancelled swipe must not complete or delete a set. Quick set swipes use the last observed pointer position on release, rather than a potentially delayed React render, so a fast swipe can still complete or remove a set reliably.
- Gym exercise dialogs handle Escape, retain keyboard focus inside the modal, and dismiss on touch or mouse backdrop taps without closing when the gesture starts inside the sheet. Desktop set rows follow light/dark surface tokens; small-screen cardio controls remain tappable.
- Browser storage failures show a warning during active workouts; raw unreadable Gym snapshots are backed up before replacement. Gym cloud sync already exists through namespaced personal state for each workspace; the mounted Gym surface now listens for applied remote snapshots. Independent profile workspaces are not merged across devices automatically.
- Retired Gym rest-notification permission prompts and the Gym rest countdown are absent. Workout action haptics remain optional.

## Mobile PWA startup and offline

- Service worker serves the cached home shell immediately when available, then refreshes it in the background. An uncached first launch still uses the network; non-home navigations keep network-first error handling. It must not register push-delivery listeners.
- The installed mobile/tablet startup overlay clears as soon as navigation is restored, without waiting for workspace network requests. Cached data can populate the visible screen afterward. No artificial minimum delay; its 7-second fail-open remains. Regular desktop/browser never shows the overlay.
- No fabricated loading delay or full-screen animation on each internal tab navigation. In particular, page and workspace scroll restoration is instant (never CSS smooth-scroll). Primary To Do and UTD chunks preload as soon as the initial screen hydrates; secondary chunks preload while idle. Screens mount only on first visit, stay retained between destinations, and navigating does not trigger a separate visited-state render. The mobile dock commits stationary taps at touch release, with no selected-tab animation delay; keyboard, mouse, and swipe navigation still work. Support reduced motion and both themes.
- Auto appearance defaults to Dallas/UTD sunrise and sunset without location permission or network access; open/suspended sessions update on a minute timer and resumption. Manual Light/Dark and device System remain available.
- Do not request notification permission, show push reminders, or resurrect notification actions. Legacy persisted reminder rows may remain inert in existing Durable Objects, but notification runtime modules and routes are removed.

## Native modal motion

- Native `ModalSheet` dialogs fade in over 160ms, including their backdrop, on mobile and desktop. Entry is opacity-only: no translate/scale, page shift, or change to bottom navigation. Reduced-motion preferences disable both animations; Escape, focus containment and restoration remain native.
- Destructive confirmation sheets consume Escape before it can close the event/task editor or other page beneath them. Escape cancels an idle confirmation only; while an action is pending it cannot dismiss the confirmation or the underlying editor.

## Design quality checks for every UI PR

Check 320/375/390/430px portrait, phone landscape, tablet, desktop; light/dark; browser vs installed PWA; safe areas; keyboard open; navigation away/back; long content; empty/error/offline states. Persistent mobile controls keep at least a 44px hit target even when the visible chrome stays compact. On device, verify actual iOS PWA behavior if available; Chromium viewport emulation is not proof of Safari correctness. Make controls obvious, avoid giant empty panels, nested cards, decorative badges, and repeated headings.

## Validation and delivery

`npm run lint`, `npm run typecheck`, `npm test`, `npm run build:worker` are available. Running them or deployment is a separate action from editing documentation. `main` is the canonical branch. GitHub Actions automatically validates it, while Cloudflare Workers Builds independently auto-builds/deploys successful `main` pushes. `legacy/main` is the read-only pre-cutover recovery snapshot; `clean-main` is retained only as the staging branch used for the clean-history migration. Never say a test was run simply because it was added. **Do not manually trigger a deployment** without an explicit instruction; verify Cloudflare's check before claiming the live site is updated.
