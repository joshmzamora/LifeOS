# Mobile refinement notes

This pass follows the initial mobile-first rebuild and focuses on the remaining product-level issues visible in the iPhone captures.

## What changed

- Calendar workload metrics are now a readable 2x2 glance surface instead of four tiny columns.
- Calendar header/filter/view chrome is tightened so the schedule reaches the viewport sooner.
- To Do course sections and controls are denser without shrinking primary task text.
- Roommates secondary filters wrap rather than clipping horizontally.
- UTD Tracker actions are quieter and tracker rows remain the visual priority.
- Gym keeps all three primary actions visible in one row.
- Hours preserves the 2x2 action model while raising small control text.
- Dining keeps all meal periods visible and raises menu text legibility.
- Bottom navigation is visually flatter and less like a floating desktop toolbar.

## Architecture

`mobile-first/index.css` is the only page-level mobile import. It composes the structural foundation and the real-device refinement module. This keeps the cascade explicit without returning to a stack of unrelated `mobile-*-fix.css` files.
