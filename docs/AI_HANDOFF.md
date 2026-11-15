# LifeOS: start here for every AI coding session

Updated 2026-11-15. This is an orientation document, not a substitute for reading current source code.

## First five minutes

1. Read `/AGENTS.md`, `docs/AGENT_COORDINATION.md` (cross-chat shared status and parallel work), and the nearest scoped `AGENTS.md` for files you plan to edit.
2. Read `README.md`, `docs/CURRENT_PRODUCT_CONTRACT.md`, and `docs/RUNTIME_DATA_FLOW.md`; use `docs/FILE_INDEX.md` to locate ownership quickly. For a regression, use `docs/AI_DEBUGGING_RUNBOOK.md`; for persisted data or migrations, use `docs/STATE_COMPATIBILITY.md`.
3. Fetch current GitHub `main` head, **all open PRs and their changed source owners**, and CI/Cloudflare checks. If working locally, `npm run agents:status` provides a read-only snapshot with a GitHub token; ChatGPT agents should use their connected GitHub tool. Verify the actual checked-out branch and implementation. **Docs explain intent; code and tests decide what is currently true.**
4. Read existing tests and canonical CSS owner before editing. Do not invent a second UI generation.
5. Make the smallest coherent change, run available focused checks (see `docs/VALIDATION_AND_RELEASE.md`), document any unverified test/device behavior, and report the exact commit and deployment status.

## Product in one paragraph

LifeOS is a personal scheduling, tasks, routines, and campus companion: Next.js 16 + React 19, Cloudflare Worker + SQLite Durable Objects, client offline caches, installed-phone PWA. The primary navigation prioritizes Upcoming, To Do, Dining, and More. My Calendar remains accessible from Upcoming; Gym, campus hours, Roommates, and Settings remain accessible from More. Deterministic domain commands and the scheduler own actual commitments. Personalized profile data must remain isolated by profile/workspace, **except the user-explicit original Josh To Do shared-list mode** which uses one predictable Cloudflare Durable Object without login. Never carry that exception over to Calendar or other profiles; do not hardcode personal information into shared UI.

## Recent design decisions that must survive future edits

- **2026-10-14: Notifications removed.** No permission prompts, push notifications, chore alerts, or automatic morning/evening reminders. The old notification client, action, coordinator, VAPID, and delivery modules have been deleted. Only one-time browser push cleanup and a delete-only Durable Object alarm hook remain to retire older installs.
- **2026-11-15: iPhone Liquid Glass.** The installed phone app uses an iOS 26-style glass material: ambient tinted backdrop, floating blurred dock, large plain titles, capsule controls and grouped glass cards. `app/styles/glass.css` is the single owner (phone media query only; desktop untouched); see `docs/LIQUID_GLASS.md`. Real blur is reserved for floating chrome, never scrolling cards. Do not bring back the boxed accent-rail phone masthead, the four-tile title mark on phones, or flat pure-black phone pages.
- **2026-11-15: To Do is grouped cards.** Each list is one glass card with round checks, an open/overdue/due-today summary under the title, a capsule list picker, and a "+" entry line at the foot of the card. An empty list collapses to a single name + entry row. Data, markers, drafts and the flat (non-dropdown) picker are unchanged.
- **2026-11-15: Gym accent.** On phones Gym's `--green` accent is the training green (lime on dark, evergreen on light) so primary actions no longer look disabled, and Gym text colors are theme-aware instead of fixed light-theme grays.
- **2026-11-14: Daily-first navigation.** The dock opens Upcoming, To Do, and Dining in one tap; More provides direct Gym and Campus hours links. The Dining destination always selects the Dining section, even if the UTD hub is showing another section. Preserve instant touch-release, keyboard tab selection and dock swipes; do not reintroduce the intermediate UTD shortcuts menu.
- **2026-10-14: Performance first.** Show cached content immediately and refresh quietly. Secondary workspaces load on demand. Do not block Dining on gym/campus status, force unnecessary page reloads, or add new startup waterfalls.
- **2026-11-14: UTD Dining.** Dining is the default UTD section. Dining Hall West uses an independently requested daily menu; same-day cached dishes may remain visible up to 24 hours old while a normal 30-minute refresh is revalidated. Installed PWAs following Today advance at Dallas midnight; manual retries keep saved dishes visible on source failure. Do not show another date's dishes. Put prepared-food stations above condiments. Compact iPhone list layout.
- **2026-10-15: Original Josh To Do restored.** Zero-setup automatic sharing of the original Josh list across devices is intentional despite its unauthenticated access risk. The Worker must migrate post-October per-device Josh tasks without deleting original copies. No pairing screen or user actions required. Joel/Arav stay independent.
- **2026-10-14: Mobile To Do.** A flat, horizontally scrollable **button menu** for All, Personal, classes, and Completed. **No dropdown menu on mobile To Do.** One composer, simple document-like checklist, tap-to-edit, completed view as a direct menu choice. Desktop advanced actions may remain. On desktop To Do, sidebar **New task** and the `N` shortcut focus that same composer instead of opening a duplicate editor; existing per-list drafts are retained.
- **2026-11-14: To Do focus and Track navigation.** Scroll the selected list into view. An async task save must not refocus a hidden composer after switching lists, Completed, or Track; keep each list's unsent draft. A Track request from More stays pending until the lazy To Do component mounts, then is consumed exactly once.
- **2026-10-14: Floating +.** Only rendered for Calendar (Week and Upcoming) after navigation restoration, opens an event for the selected day. Never display that global button on To Do, UTD, Roommates, More, or Settings. Preserve the desktop sidebar action.
- **2026-10-14: PWA startup.** A minimal LifeOS splash is limited to installed mobile/tablet standalone mode; disappears when the workspace is ready (including cached data), no artificial minimum, seven-second fail-open fallback, reduced-motion support.
- **Long-running UI preference.** Native-feeling installed iPhone PWA, compact content-first hierarchy, readable labels, 44px hit targets, 16px text inputs, light/dark and safe-area correctness. Desktop uses sidebar, denser interactions, keyboard/hover. Avoid over-designed nested cards, generic marketing prose, or excessive whitespace.
- **Delivery constraint.** `main` is the canonical branch after the 2026-10-16 clean-history cutover. Cloudflare Workers Builds automatically builds/deploys successful `main` pushes, while GitHub Actions validates `main` automatically. `legacy/main` is the read-only pre-cutover recovery snapshot; `clean-main` is retained only as the staging branch used for the migration. Do not manually dispatch CI or call Vercel, Cloudflare deploy, or Wrangler deploy unless explicitly requested. Confirm CI, the Cloudflare build check, and the served revision before claiming the live app is updated; never claim tests passed without actually running them.
- **Execution constraint.** Prefer editing existing owners, avoid unrelated refactors, excessive CI runs, and chains of micro-commits. Document new durable behavior in this file and the most specific contract.

## Decision precedence

The latest explicit request beats historical proposals. Many older `docs/*research*.md` files and old code generations are design explorations, not current requirements. Especially: Outlook/AI Inbox and notification systems existed historically but are not authorization to restore them. A newly edited feature must preserve currently supported data formats even if the corresponding old UI is gone.

## Important places to go next

| Change | Source owner | Further reading |
| --- | --- | --- |
| App shell, mobile bottom navigation, + | `components/lifeos-app.tsx`, `lifeos-navigation-shell.tsx`, `navigation.tsx`, `lib/hooks/use-app-navigation.ts` | `docs/CURRENT_PRODUCT_CONTRACT.md` |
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
