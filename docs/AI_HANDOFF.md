# Pod (LifeOS) handoff

Updated 2026-12-29. For what to work on next, see [`NEXT_STEPS.md`](./NEXT_STEPS.md). This is an orientation document, not a substitute for reading current source code.

## Where things stand (December 29, 2026)

[PR #790](https://github.com/joshmzamora/LifeOS/pull/790) merged as [`d08e331`](https://github.com/joshmzamora/LifeOS/commit/d08e3318bcf27b5a58f5cc9614b3250b1a1d4fe7). **Workers Builds: lifeos** reported `success`. The live PWA on a physical phone was not verified.

| Area | Evidence and limits |
| --- | --- |
| Gym History drafts (#790) | Reopening **Edit** via the pencil or hold menu now keeps unsaved edits until Save or Cancel; collapsed edited rows show `· Unsaved edits`, Cancel resets errors/number drafts, and whitespace-only names show an alert. Covered by `gym-history-number-editing.test.tsx`. |
| To Do document recovery (#790) | Unseen text recovered after a concurrent block restyle/move/delete now keeps bold, italic, links, and other inline marks in both `words first` and `restyle first` orders, with exact `ContentString` clocks in `returned-text-v1`. Covered by `todo-document-recovery.test.ts`. |
| UREC hours & feed check (#790) | `datedHours` now prefers the narrowest matching override so Rec Center West's Jan 4–10 open hours aren't shadowed by `Dec. 17 – Jan. 10th \| Closed`. Verified against live `https://urec.utdallas.edu/`. Added on-demand `npm run check:feeds` (4/5 passed; Dining API returned HTTP 403). |
| Suite week rollover (#790) | `mondayKeyOf` now uses `America/Chicago` (with `longestWeeklyStreak` anchored at midday UTC and `demo-suite.ts` anchored at `06:00Z` clamped to `now`), matching the product contract. Tests cover CST, CDT, and both DST weekends. |
| Opening, profiles & long lists (#783–787) | First taps, offline checks, 250 ms retired-notification cleanup bound, and zero scroll-height growth on uniform 5,000-row lists in mobile WebKit. Physical iPhone timings remain unverified. |

For #790, `npm run lint`, `npm run typecheck`, `npm test` (1,671 web + 6 core + 25 scheduler tests green after updating `suite-clock.test.tsx` to Dallas midnight), `npm run build:worker`, and `npm run docs:check` passed. `npm run test:e2e` was **not run** (Playwright browsers absent in that VM). See [next steps](NEXT_STEPS.md) for remaining real-device checks and decisions.

Simple Gym opens the workout as a list. Type into a row, then tap its check. The top bar keeps Finish and Focus mode available while scrolling. Focus mode and Detailed Gym share the one-lift controls. Both views edit the same active workout. Keep the history and offline recovery paths covered when changing either layout.

The workout list landed in #767 and training tools in #768. Per-lift equipment increments live in device preferences. Keep preview, Start, repeat and Focus on the same coach calculations. The exercise menu now previews optional warm-up sets. Progress uses the finished workout history for its muscle breakdown. Both use the existing set types and storage format. The end-to-end test in `simple.e2e.ts` follows one workout from warm-up through the report.

| Merged work | What changed |
| --- | --- |
| #752–754 | Personal-state recovery, optional Events availability and Gym resume |
| #755–758 | Mobile motion, shared controls, To Do filtering and retained scrolling |
| #759–764 | Profile entry, tab switching, dock feedback, startup and first tap |
| #765–766 | Gym previews, training week, visual exercise history and session-only swaps |

Run installation and build checks with Node 22 and the committed lockfile. Run browser tests against a Worker built from the same checkout. Compare timings on the same machine with other builds stopped.

**Shipped December 24 to 26**

| PR | What |
| --- | --- |
| #740 | Chore stickers: a QR code finishes a chore without opening Pod |
| #741 | The opening is one continuous movement |
| #742 | A real click on iPhone; Tide's Extras: tilt, sounds, AR |
| #743 | The website's demo is Pod itself, in a frame without storage or network |
| #744 | Polish of every phone and computer screen |
| #745 | Pod stats: which screens each person opens, visible to all three |
| #746 | To Do document: words another device hasn't seen survive a restyle |
| #747 | Optional Face ID lock for one person's To Do list ([`PROFILE_LOCK.md`](./PROFILE_LOCK.md)) |
| #748 | Fixes from playing three roommates: double taps, small phones with large text |
| #749 | Dropped tests that only checked source wording |
| #750 | Saving a set no longer reads the whole Gym history back |
| #751 | Less work before the first paint; finished tasks free their reserved time |

**Things that cost time, so you don't repeat them**

- A Playwright server left over from a stopped run keeps answering on its port with old data (`reuseExistingServer`). If several specs fail oddly, stop it or use a fresh `E2E_PORT`.
- `app-feel` "the highlight glides" and `sheets` "slides away" count animation frames. They fail on a busy machine and pass on a quiet one.
- Run browser specs in two or more groups with different ports. Each port has its own local database.
- Startup was profiled: over half of what loads is React and Next.js, and the longest block is the framework starting the page. Splitting Pod's own code further would gain a few milliseconds.
- Josh reads on a phone and wants short, plain updates.

## First five minutes

1. Read `/AGENTS.md`, `docs/AGENT_COORDINATION.md` (cross-chat shared status and parallel work), and the nearest scoped `AGENTS.md` for files you plan to edit.
2. Read `README.md`, `docs/CURRENT_PRODUCT_CONTRACT.md`, and `docs/RUNTIME_DATA_FLOW.md`; use `docs/FILE_INDEX.md` to locate ownership quickly. For a regression, use `docs/AI_DEBUGGING_RUNBOOK.md`; for persisted data or migrations, use `docs/STATE_COMPATIBILITY.md`.
3. Fetch current GitHub `main` head, **all open PRs and their changed source owners**, and CI/Cloudflare checks. If working locally, `npm run agents:status` provides a read-only snapshot with a GitHub token; ChatGPT agents should use their connected GitHub tool. Verify the actual checked-out branch and implementation. **Docs explain intent; code and tests decide what is currently true.**
4. Read existing tests and canonical CSS owner before editing. Do not invent a second UI generation.
5. Make the smallest coherent change, run available focused checks (see `docs/VALIDATION_AND_RELEASE.md`), document any unverified test/device behavior, and report the exact commit and deployment status.

## Product in one paragraph

Pod runs on Next.js 16 and React 19 with a Cloudflare Worker, SQLite Durable Objects and local offline caches. On phones, the profile button opens Profiles and screens missing from the dock, including To Do by default. Gym and Chores start in Simple mode. Detailed layouts are available in Settings. Each resident profile has its own To Do list across devices. Suite chores and Tide are shared across profiles. Keep Calendar and individual workout details scoped to the correct workspace. See the [screen map](UI_ARCHITECTURE.md) and [data boundaries](RUNTIME_DATA_FLOW.md).

## Guardrails that must survive future edits

Full current behavior is in `docs/CURRENT_PRODUCT_CONTRACT.md`, and the reasons behind it are in `docs/DECISIONS.md`. The rules most often broken by accident:

- **Look:** one stylesheet, one set of tokens, the same parts on every screen (`docs/DESIGN_SYSTEM.md`). Blur is only for floating chrome. Write unprefixed `backdrop-filter` only.
- **Dock:** up to five tabs each profile chooses (Events, Gym, Chores, Dining and Tide by default). The profile button (Profiles + More) is at the top right, not in the bar. The sidebar lists Home, those tabs, then every other screen. No floating +.
- **Tide:** never punishes absence, weekly goals only, one celebration per moment (`docs/ORCA.md`).
- **To Do:** opens on the profile's shared task lists with their flat phone picker. Open document opens the private rich-text document. Inline per-list entry, no global quick-add. Don't touch list markers or legacy storage keys.
- **Performance:** cached content first, quiet refresh, lazy secondary screens, no startup waterfalls.
- **Touch:** `:hover` styles live only inside `@media (hover: hover)` (enforced by `css-contract.test.ts`), and every phone control keeps a 44×44px hit area (`e2e/touch-targets.e2e.ts`). After changing the opening or the mark, regenerate the icons and iOS launch images with `apps/web/scripts/generate-brand-images.mjs`.
- **Notifications** stay removed.
- **Sharing.** Resident task lists follow the selected profile and support an optional [list lock](PROFILE_LOCK.md). The suite is shared among residents. Calendar, Gym details and the To Do document follow the active workspace. See [workspace and profile scope](STATE_COMPATIBILITY.md#workspace-and-profile-scope).
- **Retired surfaces** (Today, Inbox, Plan Day, Notes, Coordinator, browser bridge, UTD popup) stay retired unless Josh explicitly brings one back.
- **Delivery:** `main` is canonical. Run applicable validation locally; GitHub Actions is not used. Cloudflare Workers Builds deploys `main`. Never manually deploy without a request. Never claim checks you didn't run.
- **Scope:** edit existing owners, avoid unrelated refactors and chains of micro-commits. Autonomous runs work only from `agent-ready` issues (`docs/AGENT_COORDINATION.md`).

## Decision precedence

The latest explicit request beats historical proposals. Many older `docs/*research*.md` files and old code generations are design explorations, not current requirements. Especially: Outlook/AI Inbox and notification systems existed historically but are not authorization to restore them. A newly edited feature must preserve currently supported data formats even if the corresponding old UI is gone.

## Important places to go next

| Change | Source owner | Further reading |
| --- | --- | --- |
| App shell, dock, sidebar, deep links | `components/lifeos-app.tsx`, `lifeos-navigation-shell.tsx`, `navigation.tsx`, `lib/hooks/use-app-navigation.ts` | `docs/UI_ARCHITECTURE.md` |
| Profiles sheet and More screens | `components/mobile-profiles-surface.tsx`, `lifeos-workspace-views.tsx` | `docs/CURRENT_PRODUCT_CONTRACT.md` Navigation |
| Tide, the suite orca | `components/tide-view.tsx`, `tide-ocean.ts`, `orca-bar.tsx`, `lib/suite/orca.ts` | `docs/ORCA.md` |
| Shared suite (rotation chores, shared chores, XP, gamification) | `components/simple-chores.tsx`, `suite-chores-board.tsx`, `lib/hooks/use-shared-suite.ts`, `lib/suite/`, `lib/storage/shared-suite.ts`, `worker/lifeos-user-with-shared-suite.ts` | `docs/RUNTIME_DATA_FLOW.md` Shared suite |
| Gym RCW templates, simple home, weight stepper, suite XP posting | `components/simple-gym.tsx`, `components/gym-set-list.tsx`, `lib/gym/rec-center-west-program.ts`, `lib/suite/post-xp.ts`, `components/gym-home-view.tsx`, `gym-focus.tsx`, `gym-workout-sheets.tsx`, `gym-surface.tsx` | `docs/CURRENT_PRODUCT_CONTRACT.md` Gym |
| Events | `components/events-view.tsx`, `lib/events/`, `app/api/events/` | `docs/RUNTIME_DATA_FLOW.md` |
| To Do | `components/todo-workspace.tsx`, `todo-document-*.tsx`, `simple-todo-*.tsx`, `todo-task-composer.tsx`, `lib/todos/`, `lib/hooks/use-shared-todos.ts` | `/AGENTS.md` To Do section |
| UTD Dining / hours / gym | `components/utd-*.tsx`, `lib/integrations/utd/` | `lib/integrations/utd/README.md` |
| PWA splash/offline/gestures | `components/mobile-pwa-launch-screen.tsx`, `service-worker-registrar.tsx`, `public/sw.js`, `lib/pwa/` | `docs/CURRENT_PRODUCT_CONTRACT.md` |
| Persistent entities/commands | `src/worker/`, `src/server/`, `packages/core/`, `packages/commands/` | `docs/RUNTIME_DATA_FLOW.md` |
| Styling | `apps/web/src/app/lifeos.css` | `docs/DESIGN_SYSTEM.md` |

## Cross-chat consistency

Separate ChatGPT chats do not automatically share conversation context. Each agent must re-fetch repository facts, coordinate active PRs, and use the common status fields in `docs/AGENT_COORDINATION.md` when reporting. The actual head SHA, checks and served app revision may differ; never copy another chat's unverified completion claim.

## End-of-session handoff template

In PR or completion summary: user request; important behavior kept; exact changed files and ownership; migrations/storage implications; tests actually executed (or **not run**); visual/device checks actually executed (or **not run**); remaining issue; GitHub commit/PR; Cloudflare build/deploy check status and whether the live device version was actually verified. If design intent changed, update relevant docs as part of the same change.

## What this documentation does not guarantee

Agent file conventions differ across Codex, Claude and Copilot. Root entrypoints and scoped guidance make these instructions discoverable, but no repository file forces every possible AI tool to read it. Require the next agent to start with `AGENTS.md` if the tool does not discover it automatically.
