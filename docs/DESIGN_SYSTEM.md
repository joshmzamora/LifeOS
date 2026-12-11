# Design system

Owner: `apps/web/src/app/lifeos.css`, the only stylesheet. It styles phone and desktop, light and dark, for every profile. Rules are enforced by `apps/web/src/components/css-contract.test.ts`.

## How it is built

| Section | Holds |
| --- | --- |
| 1 Tokens | Every color, radius, type size, duration and easing |
| 2 Base | Elements, the one press response, keyframes |
| 3 Parts | Card, row, buttons, segmented control, stepper, chips, fields, pills, notices, toast, sheet |
| 4 Shell | Page, dock, sidebar, splash |
| 5 Screens | Layout only, per tab |
| 6 Desktop | The single layout breakpoint |
| 7 Preferences | Hover, reduced motion, reduced transparency |

## Rules

1. **Use a token.** A screen never writes a color, radius, duration or easing. If something looks wrong everywhere, change the token.
2. **Join a part.** To make a new card, row or button, add its class to that part's selector list in section 3. Section 5 then only positions it. For new markup prefer the shared classes: `lifeos-page-header`, `lifeos-page-title`, `lifeos-stepper`, `lifeos-segmented`, `lifeos-filters`, `lifeos-action`, `lifeos-field`, `lifeos-panel`, `lifeos-toast`, `lifeos-empty`.
3. **No `!important`.** Parts use `:where()`, so a plain class in section 5 already wins. If a rule doesn't apply, fix the order or the selector.
4. **One stylesheet, one layout breakpoint.** Write for the phone first. Section 6 is the only place that rearranges for desktop.
5. **Blur is for floating chrome** (dock, toast). Scrolling cards use `--fill`. Write unprefixed `backdrop-filter`; the build adds `-webkit-`.
6. **44px targets on phones** (`--tap`). If a control looks smaller, extend it with a pseudo-element. `e2e/touch-targets.e2e.ts` hit-tests them.

## Color

Each tab has one accent, `--accent`, built from one formula. Only `--hue` changes: Calendar 252, Gym 155, Chores 295, Dining 75. `navigation.tsx` sets `data-lifeos-tab` on `<html>`, so sheets and toasts match too. Use `--accent` for the primary action, the selected tab and progress; `--accent-soft` for tinted surfaces. `--good`, `--warn` and `--bad` are for status only.

## Motion

One curve (`--ease`), three speeds: `--t-press` for touch, `--t-state` for color and reveal, `--t-sheet` for overlays. Sheets rise on phones and scale in on desktop. Tabs switch instantly. Scripted gestures use `var(--ease)` too. Reduced motion collapses the three speeds.

## Overlays

Every overlay is the same sheet. Use `ModalSheet`, `ConfirmActionSheet` or a `sheet-backdrop` wrapper. Never use `window.confirm` or `window.alert` in a live screen.

## Verifying a change

Run `css-contract.test.ts` and `npm run test:e2e`, then look at 320, 390 and 430px, short landscape and desktop in both themes. WebKit emulation doesn't show real safe areas or the keyboard, so confirm those on an installed iPhone. After changing the splash or `--bg`, run `node scripts/generate-launch-images.mjs` from `apps/web`.

## Screens without styles

To Do, My Calendar, More, Settings, Track, Campus hours and their editors have no route for any profile. Their code and saved data remain, but their CSS was removed on 2026-12-10. To bring one back, style it with the parts above. The old CSS is in git at `2d52b38` for reference; don't restore it.
