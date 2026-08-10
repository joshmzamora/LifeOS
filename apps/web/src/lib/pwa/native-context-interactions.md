# Native context action boundaries

The standalone long-press and committed-session swipe layer only invokes controls that LifeOS already renders.

- Long-press task: Complete/Reopen, Edit, Delete. Delete still opens the existing confirmation sheet.
- Long-press event: Edit, Delete. Delete still opens the existing confirmation sheet.
- Long-press committed work session: Start/Complete, Move, Skip when those controls already exist.
- Swipe committed work session right: Start or Complete.
- Swipe committed work session left: Move through the existing defer/proposal flow.
- Missing directions are resisted instead of exposing hidden actions.
- No new scheduler or mutation path is introduced.
- No vibration or native haptic API is claimed; feedback is visual-only in the PWA.
