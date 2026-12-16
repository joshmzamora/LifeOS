# Tide, the suite orca

Tide is one shared pet for Josh, Joel and Arav. It sits in a strip at the top of Calendar and Dining (and Gym and Chores in Detailed layout) when `tideBar` is enabled, and can also be opened from Profiles → More or a Tide tab. It turns the shared suite's XP into something the roommates look after together: **chores feed Tide, workouts train Tide**. The default name is Tide. Anyone can rename it, and the new name reaches every profile. "Shamu" is avoided on purpose, because it is SeaWorld's trademarked character.

## Where it lives

| Piece | File | Notes |
| --- | --- | --- |
| Model (pure) | `apps/web/src/lib/suite/orca.ts` | Name, growth stage, weekly fish and hoops, mood, tricks, helpers and recent moments, all derived from a `SuiteSnapshot`. Tests: `orca.test.ts`. |
| Bar | `apps/web/src/components/orca-bar.tsx` | Strip above Calendar and Dining (and Detailed Gym/Chores) when `tideBar` is on; stays mounted when hidden so `OPEN_TIDE_EVENT` still opens the sheet. Plays a trick or a catch when a new moment arrives, with a toast. Tapping opens the sheet; holding offers Open or Hide this bar. |
| Sheet | `apps/web/src/components/orca-sheet.tsx` | Shared rename and three views. Week shows suite goals, contributions, personal quests and level progress. Rewards has replayable tricks, growth and badge requirements. Pod lists scores and recent activity. |
| Drawing | `apps/web/src/components/orca-scene.tsx`, `orca-renderer.ts` | WebGL 2 renders the orca between SVG water and foreground toys. The animated SVG body remains visible during loading, on failed downloads and on devices without WebGL. |
| Shared state | `apps/web/src/lib/hooks/use-shared-suite.ts` | `SharedSuiteProvider` (mounted once in `lifeos-app.tsx`) and `useSuite()`, including `renamePet`. |
| Storage format | `apps/web/src/lib/storage/shared-suite.ts` | Optional `pet: { name }` on the snapshot and the `rename-pet` operation. |
| Worker | `apps/web/src/worker/lifeos-user-with-shared-suite.ts` | Persists `pet` with the rest of the suite snapshot. |
| E2E | `apps/web/e2e/orca.e2e.ts` | Bar on every tab, feeding on chore completion, name sync across profiles. |

There is no separate pet database. Everything Tide shows is computed from the suite's existing XP ledger (`xpEvents`) plus the stored name, so Gym XP, chore XP and quests keep working exactly as before.

## Rules

These came from research on habit apps with pets (Finch, Habitica, Duolingo, shared couple-pet apps). Keep them when changing Tide.

1. **No guilt.** Tide never gets sick, sad, hungry or dies. Missing days lowers nothing. The quietest mood is "waiting" and the strip always shows a neutral weekly summary.
2. **Weekly goals, not daily streaks.** The goals are 6 fish (chores) and 6 hoops (workouts) per suite week. A missed day doesn't matter; weeks start on Monday (UTC, `mondayKeyOf`) with a fresh-start line.
3. **Split roles.** Chores feed, workouts train. Each roommate can see who helped, but the pet is the group's, so it isn't a ranking contest first.
4. **Celebrate the moment.** A new moment plays once: a trick for a workout, a fish catch for a chore, then a toast. A device that was away gets one animation and "N more while you were away", not a backlog.
5. **Growth is permanent.** Stages come from lifetime suite XP (calf 0, juvenile 400, young 1,200, adult 3,000, leader 6,000) and never go back down. Tricks unlock by lifetime hoops (hoop jump 0, spin 10, tail splash 25, backflip 50).
6. **Avoid overjustification.** Tide decorates real progress; it never invents rewards or nags people to open the app.

## How moments are counted

- The ledger is replayed in operation order by activity kind and `refId`. Undo removes credit and a new completion credits the latest helper. The same rule drives fish, hoops, activity badges, gym streaks and unclaimed quests.
- Any two logged workouts earn the gym quest. Its existing claim ID (`westside-2`) prevents a second payout during the transition. The trash quest appears for the assigned roommate while open and for whoever actually took it out. Clean sweep follows the current weekly assignments. Claimed bonuses remain in the ledger.
- The strip labels both activity counts and shows the total XP ready to claim. Growth, level and badge announcements share the activity toast. Replaying tricks on Rewards never posts XP.
- Mood compares this week's progress with how much of the week has passed: thrilled, happy, content or waiting.
- The bar remembers what this device has already shown in profile-scoped localStorage (`lifeos.orca.seen.v1` for the newest moment, `lifeos.orca.milestones.v1` for stage, level and badges). On first load it records the current state without playing anything.
- While the full-screen workout log covers the bar, or while the strip is hidden (`visible === false`), celebrations wait until it is visible again.
- On an installed phone, the bar eases from 62 to 46 points once the visible tab scrolls past 18 points, and back near the top (8 points). The name, the note and both weekly meters stay. `native-app-chrome-runtime.ts` sets `data-lifeos-scrolled` on `<html>` from `.workspace` or the visible `.utd-hub_content`.

## Styling

The mesh is the [Grab3D Orca](https://grab3d.com/models/animals/orca/) light GLB, released under CC0 1.0. LifeOS serves the original file as `apps/web/public/tide-v1.glb`. The renderer assumes this particular file's coordinate system and buffer layout. It reads the base texture, bends the tail in the vertex shader and lights the skin in the fragment shader. The bar and habitat share the decoded asset. Changing the mesh requires checking its layout, updating the asset version and checking a full stroke and turn in both views.

The underwater scene uses theme-specific `--tide-*` colors. The compact portrait fits the whole orca, including the dorsal fin and flukes. The larger habitat adds drifting fish and bubbles. Dragging moves the orca and changes its heading. Tapping, tossing the ball and replaying learned tricks only affect local animation state. Ambient motion respects Reduce Motion and the device’s Ocean motion setting. Reduce Motion also shortens tricks. The Gym and Chores quest panels reuse the same weekly reward IDs as the sheet.

## Changing it

- New trick or stage: edit `ORCA_TRICKS` / `ORCA_STAGES` in `orca.ts`, add the keyframes and the `data-act` rule in `lifeos.css`, update the tests.
- New stored field: follow `docs/STATE_COMPATIBILITY.md`. Old snapshots without `pet` must keep loading (they show "Tide").
- Don't add a second pet, per-profile pets, or anything that punishes absence.
