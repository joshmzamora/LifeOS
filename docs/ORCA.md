# Tide, the suite orca

Tide is one shared pet for Josh, Joel and Arav, in its own tab: one screen of water that never scrolls. It turns the shared suite's XP into something the roommates look after together: **chores feed Tide, workouts train Tide**, and every weekly goal they meet adds something to its home for good. The default name is Tide. Anyone can rename it, and the new name reaches every profile. "Shamu" is avoided on purpose, because it is SeaWorld's trademarked character.

## Where it lives

| Piece | File | Notes |
| --- | --- | --- |
| Model (pure) | `lib/suite/orca.ts` | Name, growth, weekly fish and hoops, mood, tricks, the world (`TIDE_WORLD`), the hour (`tideHour`), news since the last visit. All derived from a `SuiteSnapshot`. |
| Screen | `components/tide-view.tsx` | Name, the two weekly goals, one line of news, three toys and More, which opens five panels of one height (Week, Tricks, World, Badges, Crew). The round **Extras** button holds what changes the ocean itself (sounds, tilt), Tide in your room and renaming. `?view=tide`. |
| Water | `components/tide-water.tsx` | Stacks the water, the world and Tide, and keeps the drawn Tide until the real one is ready. Also in the website's demo. |
| Ocean | `components/tide-ocean.ts` | WebGL 2: the water, and Tide steering itself, following a finger and doing tricks. |
| Body | `components/orca-model.ts` | The model, how it bends and how light falls on it. Shared with the portraits. |
| Portraits | `components/orca-scene.tsx`, `orca-renderer.ts` | The small Tide in the strip, on Home, on Gym's finish screen and in Settings, and the SVG drawing for devices without WebGL or the model. |
| World | `components/tide-world.tsx` | One drawing for each thing the suite has earned. |
| Strip | `components/orca-bar.tsx` | Only for a tab bar without Tide: above Events and Dining (and Detailed Gym/Chores) when `tideBar` is on. Always mounted, because it also plays the toast for a new moment. |
| Voice | `lib/suite/tide-sounds.ts`, `tide-voice.ts` | The sounds, made in code, and when they may be heard. |
| Tilt | `lib/suite/tide-tilt.ts` | Which way is down, a shake, and asking iPhone for motion. |
| Room | `lib/suite/tide-room.ts`, `scripts/tide-usdz.py` | The models for Apple's AR viewer, one for each stage of growth. |
| Memory | `lib/suite/orca-memory.ts` | What this device has celebrated, and the last visit. |
| Postcard | `lib/suite/tide-postcard.ts` | A picture of Tide and the week, made on the phone and handed to its share sheet. |
| Shared state | `lib/hooks/use-shared-suite.ts`, `lib/suite/use-tide.ts` | The suite client, and everything the strip and the screen say about it. |
| Storage format | `lib/storage/shared-suite.ts` | Optional `pet: { name }` on the snapshot and the `rename-pet` operation. |
| E2E | `e2e/orca.e2e.ts` | No scrolling at any size, playing, claiming once, the shared name, the strip. |

Paths are under `apps/web/src/` (`apps/web/` for E2E).

There is no separate pet database. Everything Tide shows is computed from the suite's existing XP ledger (`xpEvents`) plus the stored name, so Gym XP, chore XP and quests keep working exactly as before.

## Rules

These came from research on habit apps with pets (Finch, Habitica, Duolingo, shared couple-pet apps). Keep them when changing Tide.

1. **No guilt.** Tide never gets sick, sad, hungry or dies. Missing days lowers nothing. The quietest mood is "waiting". At night it sleeps, whatever the week was like, and wakes for whoever visits.
2. **Weekly goals, not daily streaks.** The goals are 6 fish (chores) and 6 hoops (workouts) per suite week. A missed day doesn't matter; weeks start on Monday (UTC, `mondayKeyOf`) with a fresh-start line.
3. **Split roles.** Chores feed, workouts train. Each roommate can see who helped, but the pet is the group's, so it isn't a ranking contest first.
4. **Celebrate the moment.** A new moment plays once: a trick for a workout, a fish catch for a chore, then a toast. A device that was away gets one animation and "N more while you were away", not a backlog.
5. **Growth is permanent.** Stages come from lifetime suite XP (calf 0, juvenile 400, young 1,200, adult 3,000, leader 6,000) and never go back down. Tricks unlock by lifetime hoops (hoop jump 0, spin 10, tail splash 25, backflip 50, barrel roll 80, bubble ring 115, big leap 160). The world grows with every weekly goal met since the start, two a week at most: kelp 1, coral 2, a school of fish 4, starfish 6, jellyfish 9, a shipwreck 12, a turtle 16, northern lights 20, treasure 26, a blue whale 34. What comes next stays a surprise.
6. **Avoid overjustification.** Tide decorates real progress; it never invents rewards or nags people to open the app.

## How moments are counted

- The ledger is replayed in operation order by activity kind and `refId`. Undo removes credit and a new completion credits the latest helper. The same rule drives fish, hoops, activity badges, gym streaks and unclaimed quests.
- Any two logged workouts earn the gym quest. Its existing claim ID (`westside-2`) prevents a second payout during the transition. The trash quest appears for the assigned roommate while open and for whoever actually took it out. Clean sweep follows the current weekly assignments. Claimed bonuses remain in the ledger.
- The strip labels both activity counts and shows the total XP ready to claim. Growth, level and badge announcements share the activity toast. Replaying tricks on Rewards never posts XP.
- Mood compares this week's progress with how much of the week has passed: thrilled, happy, content or waiting.
- The bar remembers what this device has already shown in profile-scoped localStorage (`lifeos.orca.seen.v1` for the newest moment, `lifeos.orca.milestones.v1` for stage, level and badges). On first load it records the current state without playing anything.
- Opening the screen, every time, compares with this person's last visit on this device (`lifeos.orca.visit.v1`, by moment ID as well as time, for phones that were offline). It waits 1.3 seconds so the server's part is in it. Then something new in the world is shown off first, else one line says what roommates did ("Joel fed Tide 2 times. Arav worked out."). While it is open, a new moment plays at once, and so does something new in the world. Either way it counts as celebrated, so the strip doesn't repeat it. A line goes away when its moment is undone.
- While the full-screen workout log covers the app, or on a screen without celebrations (Home, Settings, Simple Gym and Chores), a toast waits until the next screen that has them.
- On an installed phone, the strip eases from 62 to 46 points once the visible tab scrolls past 18 points, and back near the top (8 points). `native-app-chrome-runtime.ts` sets `data-lifeos-scrolled` on `<html>`.

## The ocean

- **It never scrolls.** Everything fits down to 320 × 568, panels included. `tide-view.tsx` measures its controls, and Tide swims in the open water between them.
- On a quiet daytime visit Tide greets the viewer. News takes priority, then your own chores and workouts since the last visit: each visit plays the latest one, so a chore checked off elsewhere gets its fish here. WebGL projects the head and belly to touch coordinates. The Pet button also works without WebGL. A quick repeat starts ball play. These reactions never spend or award XP.
- **Tide steers itself.** It picks somewhere to go, turns toward it, leans and bends into the turn, and its tail works as hard as the speed needs. Every third time or so it comes to look at you. It blinks, breathes, blows bubbles and rows with its flippers. It never swims straight at you or away, because that hides its shape.
- **A trick starts at the front.** Tide first comes to the middle, so tricks look the same wherever it was. They live in `perform` in `tide-ocean.ts`; the small portraits have simpler versions.
- **The hour is real.** Sunset light around dawn and dusk, dark water at night, asleep from 11 PM to 6:30 AM on the phone's clock. It doesn't follow the app's light or dark appearance.
- **Two canvases.** The water is soft, so it is drawn at half size; Tide is drawn sharp on a clear canvas above the world. A phone below 26 frames a second gets fewer pixels; Low Power Mode's 30 is fine. Controls are plain glass without blur, because blur over water that moves is redone in every frame. A canvas that loses its graphics memory, as in a phone's background, is replaced. Nothing is drawn while the tab is hidden.
- **Standing still.** Reduce Motion, Motion: Off and Settings → Ocean motion show one quiet picture. A trick is then one picture from its best moment, for as long as it would have taken.

## Tilting the water

- **Tilt the water** in Extras is off until someone turns it on (`lifeos.tide-tilt.v1`, this device). That tap is when iPhone asks for motion. A no turns the switch off again and says so, and nothing else changes. After a new launch the first tap on Tide's screen picks the saved choice up again; iPhone remembers its answer.
- The water turns against the phone, so its surface stays level: one to one for small tips, held back softly after that. Lying flat or upside down it goes back to normal. It sloshes a little, and Tide leans after it. Bubbles rise toward the surface, wherever it is, and a shake sends up more.
- iPhones report where gravity pulls, the opposite sign of the specification. `tide-tilt.ts` explains the axes, and its tests hold Apple's documented values and both landscapes.
- It listens only while Tide's screen is in front with ocean motion on. The website's demo and the strip never tilt.

## Tide in your room

- Extras has the link only where the browser can open AR (`relList.supports("ar")`), so iPhones and iPads. It opens Apple's own viewer with an animated model. Pod never sees the camera, and nothing is downloaded before the tap.
- `public/tide-room-<stage>-v1.usdz` are about 1 MB each, for the five stages: 2.4, 2.7, 3.1, 3.5 and 3.9 metres, with a slower stroke for a bigger body. After the calf that is smaller than life, or it wouldn't fit a room. A pinch changes the size.
- iPhone needs a picture as the link's first child, at most one more element, and the file's own content type (`public/_headers`).
- Phones keep these files for good. A change needs a new version in `scripts/tide-usdz.py`, `tide-room.ts` and `/lab`.

## Tide's voice

- **Off until someone turns it on**, in Extras or in Settings → Customize the look. One setting for this device (`lifeos.tide-sound.v1`).
- Petting gives soft clicks, or a whistle when it wants to play. Tricks whistle, a fish and the flukes land with a splash, the ball goes plip. A quiet sea lies under it. `ACT_SOUNDS` in `tide-ocean.ts` says which trick sounds like what, and when in the trick.
- It is heard only on Tide's own screen, never in the strip, the background or the website's demo. It uses iPhone's `ambient` audio session, which mixes with other music and follows silent mode.
- iPhone can bring sound back silent after an app was away, and a page can't tell. So the first touch after returning starts the sound afresh (`tide-voice.ts`).
- After changing a sound, run `node scripts/render-tide-sounds.mjs <folder>` in `apps/web`. It writes WAV files and a table. Keep single sounds under about -8 dB at their peak, the sea near -33 dB on average, and nothing at 0.

## Styling

The mesh is the [Grab3D Orca](https://grab3d.com/models/animals/orca/) light GLB, released under CC0 1.0. LifeOS serves the original file as `apps/web/public/tide-v1.glb`. `orca-model.ts` assumes this particular file's coordinate system and buffer layout, and so do its numbers for the eye, the lids, the jaw and the flippers. Changing the mesh requires checking all of them, updating the asset version and checking a full stroke and turn.

The colors of the water by hour are in `tide-ocean.ts` (`LIGHT`). The controls, the sand and the drawn Tide use `--tide-*` tokens. The Gym and Chores quest panels reuse the same weekly reward IDs as the screen.

## Changing it

- New trick: add it to `ORCA_TRICKS`, `ACTS` and `perform` (`tide-ocean.ts`), the portraits (`orca-renderer.ts`) and the drawn Tide (`data-act` in `lifeos.css`).
- New thing in the world: add it to `TIDE_WORLD` and draw it in `tide-world.tsx`; it doesn't compile without a drawing. Never raise the goals of an existing one, or someone loses it.
- New stored field: follow `docs/STATE_COMPATIBILITY.md`. Old snapshots without `pet` must keep loading (they show "Tide").
- Don't add a second pet, per-profile pets, or anything that punishes absence.


## Ambient play

While Tide is awake, a small school of fish passes after a few seconds. Tide follows, later floats belly-up, then splashes or leaps. The spacing between visits varies. These visitors are separate from the permanent reef and weekly fish count. Dragging, playing or new suite activity takes priority. The animation uses the existing visible frame clock. Reduced motion draws one pose. Rain is a light effect at the surface and uses no weather service.

Pet, Ball and Trick stay visible. More opens Week and the other panels. Press Escape from those controls or close the panel to return focus to More. On a phone on its side, an open panel’s X takes the place of the profile button, which comes back when the panel closes. The demo on /get is this same screen with sample roommates, and Tide is never asleep there (`keepTideUp`).
