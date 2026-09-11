# LifeOS mobile-first UI contract

LifeOS is a phone-first personal operating system. Desktop can expose more density, but phone layouts must be designed as phone layouts rather than desktop views compressed to a narrow viewport.

## Mobile hierarchy

1. Show the user's current decision or next action first.
2. Keep top-level navigation in the persistent bottom bar.
3. Use segmented controls only for closely related subviews, with short labels and equal widths where practical.
4. Keep secondary filters and advanced actions visually quieter than primary content.
5. Prefer list rows and compact summaries over dashboard card walls.
6. Use cards only when a border/background meaningfully groups related information.

## Size and interaction

- Interactive hit regions should normally be at least 44x44 CSS pixels on phone.
- A 44px hit region does not require 44px of visible chrome. Icon and text controls can be visually compact while retaining a comfortable tap region.
- Inputs use at least 16px text on iPhone to avoid focus zoom.
- Respect top and bottom safe areas.
- The fixed bottom navigation is opaque, and every scrollable surface reserves enough bottom space that the last item can clear it.

## Width and overflow

- Primary page content must fit the viewport without horizontal scrolling.
- Never preserve a desktop table/grid merely by shrinking columns until labels truncate.
- Reflow dense rows into stacked or two-row phone structures.
- Horizontal scrolling is reserved for genuinely secondary browse collections where the clipping/scroll affordance is intentional. Primary actions and navigation must not depend on it.
- Labels that are essential to understanding a control should not be clipped mid-word.

## Surface-specific rules

### Calendar

- The month, week range, Today/Add actions, and calendar type must form one clear header hierarchy.
- My Calendar and Upcoming Calendar remain distinct.
- Filters and view mode controls should be compact and must not dominate the first screenful.
- Workload is a summary, not a dashboard wall. Weekly metrics should be glanceable.

### Upcoming

- Discovery is decision-first: value, availability, and chronology matter more than showing a dense week grid by default.
- AI-discovered events remain in Upcoming until explicitly added to My Calendar.
- Free/busy checks use the actual My Calendar schedule.

### To Do

- Prioritize capture and existing tasks.
- Course headings should consume little vertical space when no tasks exist.
- Secondary planning/detail actions should not overwhelm the task list.

### Roommates

- Chore creation should fit within a compact phone form.
- Assignee and recurrence controls are secondary to the chore name.
- Existing chores should read as list rows, not large cards.

### UTD Tracker

- Never render the desktop tracker table geometry on phone.
- Tracker name/status and today's control are the primary row content.
- Seven-day history is a compact secondary signal, represented as small dots on phone.
- Filter controls may wrap; tracker names may wrap. Neither should be clipped just to preserve columns.

### UTD Gym

- Current facility state and workout action come first.
- External links/actions must fit the viewport.
- Workout plans are compact one-column cards on phone.

### UTD Hours

- Search, place-type filter, day, and closed/open controls appear before long results.
- Quick actions form a complete 2x2 set on phone rather than a clipped horizontal rail.
- Facility/status rows stay compact.

### UTD Dining

- Meal periods must remain fully selectable on the phone viewport.
- Dietary filters may wrap instead of clipping.
- Menu items are dense list content; avoid oversized nested cards.

## CSS ownership

`apps/web/src/app/mobile-first.css` is the single page-level owner for the phone shell and cross-surface mobile layout. Do not introduce another `mobile-*-fix.css`, screenshot patch stylesheet, or page-level mobile override generation. Component styles may own component-local behavior, while cross-surface phone hierarchy and density belong here.

When a layout problem cannot be solved cleanly by reflowing semantic markup, change the component structure instead of increasing selector specificity indefinitely.
