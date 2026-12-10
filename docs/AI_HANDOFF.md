# LifeOS: start here for every AI coding session

Updated 2026-12-10. This is an orientation document, not a substitute for reading current source code.

## First five minutes

1. Read `/AGENTS.md`, `docs/AGENT_COORDINATION.md` (cross-chat shared status and parallel work), and the nearest scoped `AGENTS.md` for files you plan to edit.
2. Read `README.md`, `docs/CURRENT_PRODUCT_CONTRACT.md`, and `docs/RUNTIME_DATA_FLOW.md`; use `docs/FILE_INDEX.md` to locate ownership quickly. For a regression, use `docs/AI_DEBUGGING_RUNBOOK.md`; for persisted data or migrations, use `docs/STATE_COMPATIBILITY.md`.
3. Fetch current GitHub `main` head, **all open PRs and their changed source owners**, and CI/Cloudflare checks. If working locally, `npm run agents:status` provides a read-only snapshot with a GitHub token; ChatGPT agents should use their connected GitHub tool. Verify the actual checked-out branch and implementation. **Docs explain intent; code and tests decide what is currently true.**
4. Read existing tests and canonical CSS owner before editing. Do not invent a second UI generation.
5. Make the smallest coherent change, run available focused checks (see `docs/VALIDATION_AND_RELEASE.md`), document any unverified test/device behavior, and report the exact commit and deployment status.

## Product in one paragraph

LifeOS is a personal scheduling, tasks, routines, and campus companion: Next.js 16 + React 19, Cloudflare Worker + SQLite Durable Objects, client offline caches, installed-phone PWA. The primary navigation prioritizes Upcoming, To Do, Dining, and More. My Calendar remains accessible from Upcoming; Gym, campus hours, Roommates, and Settings remain accessible from More. Deterministic domain commands and the scheduler own actual commitments. Personalized profile data must remain isolated by profile/workspace, **except two user-explicit shared modes**: Josh's original shared To Do list, and the shared suite board (all three profiles, suite chores + XP summaries only) — both use one predictable Cloudflare Durable Object without login. Never carry either exception over to Calendar, Gym details, or other profiles' To Do; do not hardcode personal information into shared UI. Joel and Arav run the restricted basic shell (Calendar discovery-only, Gym, Chores, Dining) owned by `lib/personalization/profile-access.ts`.

## Guardrails that must survive future edits

Full current behavior is in `docs/CURRENT_PRODUCT_CONTRACT.md`, and the reasons behind it are in `docs/DECISIONS.md`. The rules most often broken by accident:

- **Phone presentation** is the Liquid Glass material in `glass.css`, phone media query only (`docs/LIQUID_GLASS.md`). Blur is only for floating chrome. Write unprefixed `backdrop-filter` only.
- **Dock:** Upcoming, To Do, Dining, More. The floating + exists only on Calendar and Upcoming. Joel/Arav basic dock is Calendar, Gym, Chores, Dining plus the discreet profile avatar; no floating + for basic profiles.
- **To Do:** the default is a rich-text document in the private workspace. File → Open task lists opens the scheduled lists with their flat phone picker. Inline per-list entry, no global quick-add. Don't touch list markers or legacy storage keys.
- **Performance:** cached content first, quiet refresh, lazy secondary screens, no startup waterfalls.
- **Touch:** `:hover` styles live only inside `@media (hover: hover)` (enforced by `css-ownership-contract.test.ts`), and every phone control keeps a 44×44px hit area (`e2e/touch-targets.e2e.ts`). After changing the launch splash, regenerate the iOS launch images with `apps/web/scripts/generate-launch-images.mjs`.
- **Notifications** stay removed.
- **Shared exceptions stay narrow:** Josh's shared To Do and the all-profile shared suite are intentionally unauthenticated (honor system). Never extend either to Calendar, Gym details, or other profiles' To Do.
- **Retired surfaces** (Today, Inbox, Plan Day, Notes, Coordinator, browser bridge, UTD popup, rest timers) stay retired unless Josh explicitly brings one back.
- **Delivery:** `main` is canonical. Run applicable validation locally; GitHub Actions is not used. Cloudflare Workers Builds deploys `main`. Never manually deploy without a request. Never claim checks you didn't run.
- **Scope:** edit existing owners, avoid unrelated refactors and chains of micro-commits. Autonomous runs work only from `agent-ready` issues (`docs/AGENT_COORDINATION.md`).

## Decision precedence

The latest explicit request beats historical proposals. Many older `docs/*research*.md` files and old code generations are design explorations, not current requirements. Especially: Outlook/AI Inbox and notification systems existed historically but are not authorization to restore them. A newly edited feature must preserve currently supported data formats even if the corresponding old UI is gone.

## Important places to go next

| Change | Source owner | Further reading |
| --- | --- | --- |
| App shell, mobile bottom navigation, + | `components/lifeos-app.tsx`, `lifeos-navigation-shell.tsx`, `navigation.tsx`, `lib/hooks/use-app-navigation.ts` | `docs/CURRENT_PRODUCT_CONTRACT.md` |
| Basic profiles (Joel/Arav restricted shell) | `lib/personalization/profile-access.ts`, `components/navigation.tsx`, `lifeos-app.tsx`, `lifeos-workspace-views.tsx` | `docs/CURRENT_PRODUCT_CONTRACT.md` Navigation |
| Shared suite (rotation chores, XP, gamification) | `components/suite-chores-board.tsx`, `lib/hooks/use-shared-suite.ts`, `lib/suite/`, `lib/storage/shared-suite.ts`, `worker/lifeos-user-with-shared-suite.ts` | `docs/RUNTIME_DATA_FLOW.md` Shared suite |
| Gym RCW templates, weight stepper, suite XP posting | `lib/gym/rec-center-west-program.ts`, `lib/suite/post-xp.ts`, `components/gym-home-view.tsx`, `gym-active-exercise-card.tsx`, `gym-surface.tsx` | `docs/CURRENT_PRODUCT_CONTRACT.md` Gym |
| Week / Upcoming Calendar | `components/week-view.tsx`, `upcoming-view.tsx`, `lib/planning/` | `docs/RUNTIME_DATA_FLOW.md` |
| To Do | `components/simple-todo-*.tsx`, `todo-task-composer.tsx`, `lib/todos/`, `lib/hooks/use-shared-todos.ts` | `/AGENTS.md` To Do section |
| UTD Dining / hours / gym | `components/utd-*.tsx`, `lib/integrations/utd/` | `lib/integrations/utd/README.md` |
| PWA splash/offline/gestures | `components/mobile-pwa-launch-screen.tsx`, `service-worker-registrar.tsx`, `public/sw.js`, `lib/pwa/` | `docs/CURRENT_PRODUCT_CONTRACT.md` |
| Persistent entities/commands | `src/worker/`, `src/server/`, `packages/core/`, `packages/commands/` | `docs/RUNTIME_DATA_FLOW.md` |
| Styling | `apps/web/src/app/lifeos.css` entrypoint + ordered `app/styles/*` layers; phone material in `glass.css` | `docs/UI_ARCHITECTURE.md`, `docs/LIQUID_GLASS.md` |

## Cross-chat consistency

Separate ChatGPT chats do not automatically share conversation context. Each agent must re-fetch repository facts, coordinate active PRs, and use the common status fields in `docs/AGENT_COORDINATION.md` when reporting. The actual head SHA, checks and served app revision may differ; never copy another chat's unverified completion claim.

## End-of-session handoff template

In PR or completion summary: user request; important behavior kept; exact changed files and ownership; migrations/storage implications; tests actually executed (or **not run**); visual/device checks actually executed (or **not run**); remaining issue; GitHub commit/PR; Cloudflare build/deploy check status and whether the live device version was actually verified. If design intent changed, update relevant docs as part of the same change.

## What this documentation does not guarantee

Agent file conventions differ across Codex, Claude and Copilot. Root entrypoints and scoped guidance make these instructions discoverable, but no repository file forces every possible AI tool to read it. Require the next agent to start with `AGENTS.md` if the tool does not discover it automatically.
