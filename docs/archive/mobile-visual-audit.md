# Mobile visual audit

> **Historical research / audit, not current implementation instructions.** Use [Current product contract](../CURRENT_PRODUCT_CONTRACT.md) and [UI architecture](../UI_ARCHITECTURE.md) for today's behavior. Read this file for design rationale, not to reintroduce removed UI.


Observed from iPhone captures after the previous mobile passes.

## Calendar / Workload
- Desktop dashboard density was stacked vertically instead of redesigned for a phone.
- Too many control layers appeared before useful content: calendar kind, legend, filters, view mode, summaries.
- Workload cards consumed too much vertical space for glance information.
- Fixed navigation covered scrolling content visually.

## To Do
- Page and component mobile padding compounded.
- Header actions and tab/filter controls consumed too much of the first screen.
- Empty course sections were spaced like content-heavy desktop sections.
- The task capture row was visually sparse relative to the information it contained.

## Roommates
- Top-level tab control and alert/filter controls were oversized.
- Assignee/filter collections behaved like clipped desktop rows.
- Chore creation initially stacked nearly every field as a full-width row.
- Existing chore rows had more vertical chrome than their information required.

## UTD Tracker
- The desktop tracker table model was the largest mobile failure.
- Tracker names truncated to preserve weekday/history and stepper columns.
- Seven weekday cells competed with the action control for the same horizontal line.
- Reset/Add/filter controls all remained simultaneously prominent.
- Number steppers dominated the row instead of the tracker name/status.

## UTD Gym
- Primary/external actions overflowed horizontally.
- Workout cards were too large and retained desktop card density.
- Exercise tags amplified vertical growth.

## UTD Hours
- Quick actions previously clipped instead of forming a phone grid.
- Closed/open controls appeared too late in the content flow.
- Filters and status cards remained visually oversized.

## UTD Dining
- Date navigation used a large hero-like card for a simple state selector.
- Meal periods and dietary filters relied on horizontal overflow.
- Nested menu cards created excessive borders, padding, and vertical length.

## Cross-app diagnosis
- The phone experience inherited desktop information architecture and then tried to repair it with media-query overrides.
- Multiple page-level mobile generations increased cascade uncertainty.
- Large tap targets were implemented as large visible controls instead of compact controls with comfortable hit regions.
- Primary controls were allowed to clip or horizontally scroll in places where the user needs to understand all choices at once.

The mobile-first rebuild addresses these patterns as system problems rather than individual screenshot bugs.
