# Design system

Owner: `apps/web/src/app/lifeos.css`, the only stylesheet. It styles phone and desktop, light and dark, for every profile. Rules are enforced by `apps/web/src/components/css-contract.test.ts`.

## How it is built

| Section | Holds |
| --- | --- |
| 1 Tokens | Every color, radius, type size, duration and easing |
| 2 Base | Elements, the one press response, keyframes |
| 3 Parts | Card, row, buttons, segmented control, stepper, chips, fields, pills, notices, toast, sheet |
| 4 Shell | Page, dock, sidebar, splash |
| 5 Screens | Layout only: Tide, Profiles, More screens, then each tab |
| 6 Desktop | The single layout breakpoint |
| 7 Preferences | Hover, reduced motion, reduced transparency |

The page a chore sticker opens (`worker/chore-sticker-page.ts`) is the one screen outside it: it carries a copy of the few tokens it needs, because it must show at once on a weak signal. Change them together.

## Shared feedback

Gym, Chores, Dining and Events share section heading type and accent-colored selection. Choices retain a visible mark, border or raised surface alongside color. Use `simple-notice lifeos-retry` with a status message and a `lifeos-action` retry button when a feed fails. A fallback link gets its own row below the message.

## Rules

1. **Use a token.** A screen never writes a color, radius, duration or easing. If something looks wrong everywhere, change the token.
2. **Join a part.** To make a new card, row or button, add its class to that part's selector list in section 3. Section 5 then only positions it. A row that opens something, the label over a field, and the quiet last button of a sheet are parts too. For new markup prefer the shared classes: `lifeos-page-header`, `lifeos-page-title`, `lifeos-stepper`, `lifeos-segmented`, `lifeos-filters`, `lifeos-action`, `lifeos-field`, `lifeos-panel`, `lifeos-toast`, `lifeos-empty`.
3. **No `!important`.** Parts use `:where()`, so a plain class in section 5 already wins. If a rule doesn't apply, fix the order or the selector.
4. **One left edge.** Titles, section headings, cards and full-width controls all start at `--gutter`; only what is inside a card is inset. A title stands in the first 60px of its header (`--row`), and a line below it hangs under that, so switching tabs never moves it.
5. **One stylesheet, one layout breakpoint.** Write for the phone first. Section 6 is the only place that rearranges for desktop.
6. **Blur is for floating chrome** (Tide dock, toast): `--chrome`, `--blur`, the lit edge `--chrome-edge`, and `--chrome-text` for quiet labels, because anything can pass below. Check labels at 4.5:1 over real content before making it clearer. Reduced transparency and increased contrast make it solid. Over scrolling screens the dock uses solid `--sheet` with the lit edge so it does not filter moving content. Scrolling cards use `--fill`. Write unprefixed `backdrop-filter`; the build adds `-webkit-`.
7. **44px targets on phones** (`--tap`). If a control looks smaller, extend it with a pseudo-element. `e2e/touch-targets.e2e.ts` hit-tests them.

7. **Computers.** Section 6 sets `--page-w` (the widest a screen gets), `--row` (a list row for a mouse) and one line for every title. Chips and segmented controls are as wide as their words. A new control joins a hover list in section 7: rows tint, filled buttons get a veil, text buttons underline. A row inside a card that clips joins the inset focus ring in section 6.

## Color

There is one accent at a time, `--accent`, with `--on-accent`, `--pop` (the second color: the middle ring, buttons on deep ground, sprays) and `--deep-1` to `--deep-3` (deep ground). `lifeos-app.tsx` puts the profile's choices on `<html>` (`data-lifeos-accent`, `-lettering`, `-corners`, `-motion`, `-text`), so sheets and toasts match too. `pod` and `ink` name their colors; every other choice only sets `--hue`, and `tab` lets the open tab set it (Calendar 252, Gym 155, Chores 295, Dining 75; `navigation.tsx` sets `data-lifeos-tab`). `--brand-*` is the mark itself: it follows the Home Screen icon (`data-icon`, `data-lifeos-icon`), not the settings. Use `--accent` for the primary action, the selected state and links.

## Making it yours

A vibe (`lib/preferences/vibes.ts`) fills in color, lettering, corners and motion. Each of those only swaps tokens, so a screen that uses tokens follows every combination: `--font-voice` for titles, names, buttons and numbers, `--r-*` for corners, `--spring`, `--glide` and `--t-*` for motion. Never write a font family, a radius or a duration in a screen.

## Motion

`--ease` for color and movement under a finger; `--spring` for small things that arrive (icons, checks, blocks of a screen), `--glide` for big ones (sheets, list rows). Speeds: `--t-press`, `--t-state`, `--t-sheet`, `--t-spring`, `--t-launch` for the installed app's opening, `--t-open` for other big reveals, `--t-show` for Tide's tricks. Scripts read them through `lib/pwa/motion-tokens.ts`, whose `prefersStill()` covers the phone's setting and Motion: Off.

Keep tab changes light. Paint the background glow once. On a dock choice, transform just the icon and at most one detail, keeping the label and hit area still. Cancel the previous motion on another choice. Avoid animated gradient stops and stroke drawing during the slide.

These move by themselves, so a screen only changes its state: a tab's content (`entrance.ts`; mark a control whose content should come from its side with `data-switches-content`), rows of a list (`list-motion.ts`), `.lifeos-segmented` (`segment-motion.ts`), the tab bar (`dock-lens.ts`), finished checks (`burst.ts`), sheets (`sheet-motion.ts`) and screens opened over a tab (`screen-motion.ts`, which uses view transitions and is skipped where they are missing). A new kind of list or check joins the selector there.

## Overlays

`lib/pwa/sheet-motion.ts` gives every sheet its pull-down and its way out, so a screen only removes the sheet and needs no closing state. A new kind of sheet joins the lists at the top of that file as well as the part in section 3.

Every overlay is the same sheet. Its lower corners (`--r-sheet`) follow the phone's own corners around it. Use `ModalSheet`, `ConfirmActionSheet` or a `sheet-backdrop` wrapper. Never use `window.confirm` or `window.alert` in a live screen.

## Verifying a change

`e2e/phone-layout.e2e.ts` measures every phone screen at five sizes: nothing wider than the phone, no words cut or wrapped inside a button, nothing under the profile button, one left edge, and tab titles at one height. Add a new screen to its list.

Run `css-contract.test.ts` and `npm run test:e2e`, then look at 320, 390 and 430px, short landscape and desktop in both themes. WebKit emulation doesn't show real safe areas or the keyboard, so confirm those on an installed iPhone. After changing the mark or the opening, run `node scripts/generate-brand-images.mjs` from `apps/web`.

## Tide

Tide's screen is in section 5 like any other, with its own tokens (`--tide-*`, `--orca-*`): dark glass on water, `--t-show` for a trick and `--t-sea` for everything that sways or drifts. It is the only screen whose colors follow the hour instead of the vibe; its claims and met goals still use `--pop`. Its rules (no guilt, weekly goals, celebrate once) are in [`ORCA.md`](./ORCA.md).

## More screens

To Do (document, task lists, Track), Settings, Campus hours, hold menus (`hold-menu.tsx`) and the item, routine and task sheets are built from the same parts as the tabs: cards, rows, chips, fields, pills, switches (`input[role="switch"]`) and the shared sheet. Screens opened outside the tab bar show a `lifeos-back-link`. Keep new controls inside those parts rather than restyling a screen on its own.
