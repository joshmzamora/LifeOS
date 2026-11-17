# LifeOS mobile-first UI contract

> **Historical, superseded.** Kept for background only. Current behavior is in [`docs/CURRENT_PRODUCT_CONTRACT.md`](../CURRENT_PRODUCT_CONTRACT.md); phone material rules are in [`docs/LIQUID_GLASS.md`](../LIQUID_GLASS.md).

LifeOS is a phone-first personal operating system. Desktop can expose more density, but phone layouts must be designed as phone layouts rather than desktop views compressed to a narrow viewport.

## Mobile hierarchy

1. Show the user's current decision or next action first.
2. Keep top-level navigation in the persistent bottom bar.
3. Use segmented controls only for closely related subviews, with short labels and equal widths where practical.
4. Keep secondary filters and advanced actions visually quieter than primary content.
5. Prefer list rows and compact summaries over dashboard card walls.
6. Use cards only when a border/background meaningfully groups related information.
7. Spend vertical space on actual content before spending it on controls, legends, helper copy, or decorative containers.

## Size and interaction

- Interactive hit regions should normally be at least 44x44 CSS pixels on phone.
- A 44px hit region does not require 44px of visually heavy chrome. Icon and text controls can be visually compact while retaining a comfortable tap region.
- Inputs use at least 16px text on iPhone to avoid focus zoom.
- Respect top and bottom safe areas.
- The fixed bottom navigation uses the existing navigation material, and every scrollable surface reserves enough bottom space that the last item can clear it.
- Do not solve density by pushing essential labels into unreadably small type. Secondary mobile labels should normally remain around 10.5-11px or larger, with primary content larger.

## Width and overflow

- Primary page content must fit the viewport without horizontal scrolling.
- Never preserve a desktop table/grid merely by shrinking columns until labels truncate.
- Reflow dense rows into stacked or two-row phone structures.
- Horizontal scrolling is reserved for genuinely secondary browse collections where the clipping/scroll affordance is intentional. Primary actions and navigation must not depend on it.
- Labels that are essential to understanding a control should not be clipped mid-word.

## Surface-specific rules

### Calendar

- Open My Calendar as the selected day’s Schedule list. Keep Timeline and Month available through one native view selector.
- Show the week range, Today, week navigation and Add before the day strip.
- My Calendar and Upcoming Calendar remain distinct.
- My Calendar week day tabs support Left/Right and Home/End keyboard focus navigation; focus alone never changes the selected date.
- My Calendar month day numbers support Left/Right (day), Up/Down (week), and Home/End (visible grid boundaries) keyboard focus navigation; only activation selects a date.
- Filters and view mode controls should be compact and must not dominate the first screenful.
- Workload is a summary, not a dashboard wall. Weekly metrics should be glanceable and readable without tiny four-column cards.
- The actual day strip and schedule should reach the viewport quickly.

### Upcoming

- Discovery is decision-first: value, availability, and chronology matter more than showing a dense week grid by default.
- AI-discovered events remain in Upcoming until explicitly added to My Calendar.
- Free/busy checks use the actual My Calendar schedule.

### To Do

- Use one shared multiline add bar. Mobile To Do has a **flat menu of buttons**, not dropdowns: All, Personal, classes/lists, Completed. Choosing a list filters the task document; All restores the overview. Browse without auto-opening the keyboard.
- Every task has a tappable options sheet with Move to list and Delete. Empty destinations remain available. Keep Undo briefly after deletion and retain errors until addressed.
- Task rows provide brief press highlighting on phones and smooth hover/focus highlighting on desktop; desktop row-options buttons fade in only on fine-pointer devices. Reduced-motion users receive immediate feedback without transitions. These effects do not affect primary navigation.
- Course headings should consume little vertical space when no tasks exist.
- Secondary planning/detail actions should not overwhelm the task list.
- Empty academic sections should feel like compact separators, not full desktop content blocks.

### Roommates

- Chore creation should fit within a compact phone form.
- Show chore name and Add together. Assignment and repeat settings expand on demand.
- Use a native roommate selector on phone in place of six filter pills. Both browser and Home Screen modes start with Chores unless the user has selected another tab in the current session.
- Existing chores should read as list rows, not large cards.
- Assignee/filter controls may wrap when needed; they should never clip offscreen as a desktop rail.

### UTD Tracker

- Never render the desktop tracker table geometry on phone.
- Tracker name/status and today's control are the primary row content.
- Seven-day history is a compact secondary signal, represented as small dots on phone.
- Filter controls may wrap; tracker names may wrap. Neither should be clipped just to preserve columns.
- Reset/Add controls are utilities, not the dominant content of the tracker screen.

### UTD Gym

- Current facility state and workout action come first.
- External links/actions must fit the viewport.
- The primary Gym action set should remain visible without horizontal clipping.
- Workout plans are compact one-column cards on phone.

### UTD Hours

- Search, place-type filter, day, and closed/open controls appear before long results.
- Quick actions form a complete 2x2 set on phone rather than a clipped horizontal rail.
- Facility/status rows stay compact.

### UTD Dining

- Meal periods must remain fully selectable on the phone viewport.
- Dietary filters may scroll horizontally as a secondary control; essential labels stay readable.
- Menu items are dense list content; avoid oversized nested cards.
- Menu type, station, and item names must stay comfortably legible on a phone.

## CSS ownership

`apps/web/src/app/lifeos.css` is the **only application stylesheet**, imported by `app/layout.tsx`. It owns all phone and desktop layout, theme tokens and feature presentation. Component CSS Modules and `mobile-first.css` were retired. Do not recreate them or add a second refinement stylesheet. See `UI_ARCHITECTURE.md` and `AGENTS.md`.

## iPhone shell and verification matrix

Safari and the installed Home Screen app share the same phone layout. Installation help is optional under More. The workspace owns bottom navigation clearance once; child pages must not add another dock-sized spacer. The shell uses the visual viewport, safe-area insets, system typography and 16px inputs. Hide the dock while the keyboard or the event sheet is open. Keep browser edge navigation native; app swipe handling applies only to the installed app.

| Surface | Acceptance |
| --- | --- |
| Calendar | Daily schedule first; previous/next week, Today, day selection and Schedule/Timeline/Month available by tap; class tasks retained in the schedule |
| To Do | Create named lists, preserve drafts, paste several tasks, filter one list, restore overview, move without dragging, delete and undo, retry failed actions |
| Event editor | Title/date/time first; options collapsed; close and review reachable; date full width and times side by side |
| Roommates | One roommate selector, compact chore capture, assignment/repeat on demand, comfortable row actions |
| UTD | Dining periods and diets fit; Hours search/actions fit; Gym plans form one vertical list |
| More / Settings | Plain rows, optional install help, existing settings and profile flows preserved |
| Layout | 320/375/390/430px portrait and 844×390 landscape; light/dark; Safari/standalone; no primary horizontal overflow; bottom content clears navigation |

Local browser verification uses Chromium with iPhone viewport/touch emulation and fixture API responses. Real Safari/WebKit, physical keyboard animation, actual home-indicator insets and live Cloudflare synchronization require device/deployment checks; viewport emulation does not prove those behaviors.

Historical fixture checks do not prove today's production UI. Reverify affected paths and actual iOS standalone behavior when possible. Use Node 22 and an explicit time zone for date-dependent tests.
