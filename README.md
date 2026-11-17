# LifeOS

LifeOS is an AI-independent personal scheduling and task system built with Next.js and Cloudflare Workers. The app keeps calendar data, tasks, routines, WorkSessions, and profile-specific state under LifeOS control; deterministic application logic owns scheduling and mutations.

## Current product

LifeOS is used mostly as an installed iPhone PWA, with a desktop layout as well. The phone dock has four destinations:

- **Upcoming** — UTD event discovery with schedule-fit checks. **My Calendar** (week calendar, event editing and work sessions) is one tap away through the switch at the top.
- **To Do** — Personal and class lists, Completed and Track, with offline queueing and live sync.
- **Dining** — Dining Hall West menus. It is the default section of the UTD hub, which also holds Gym (workout log) and Campus hours.
- **More** — Gym, Campus hours, Roommates (chores and calendar comparison), Profiles and Settings (appearance, routines, planning preferences, calendar feed and import).

Desktop shows the same destinations in a sidebar. The current behavior contract is `docs/CURRENT_PRODUCT_CONTRACT.md`.

There is intentionally no separate Today, Inbox, Coordinator, Notes, Plan Day, browser-assistant bridge, notification or workspace-backup UI in the current product. Do not route new work through those retired generations unless the product explicitly brings one back.

## Architecture

```text
apps/web/           Next.js App Router PWA + Cloudflare Worker entry point
packages/core/      Domain models and persistence contracts
packages/commands/  Typed command and life-change proposal contracts
packages/scheduler/ Deterministic scheduling logic
```

The Cloudflare Worker and SQLite Durable Objects are authoritative. Browser caches are convenience/offline layers, not sources of truth.

Tasks describe intent, deadline, priority, estimate, completion, and To Do list metadata. Concrete task placement lives in WorkSessions. Proposal-based mutations preserve deterministic validation and exact before/after state where that flow is used.

### To Do

The current To Do stack is intentionally split by responsibility. Mobile To Do uses one composer, a flat button menu (not dropdowns), and a document-style checklist:

- `apps/web/src/components/simple-todo-view.tsx` — UI and interaction state.
- `apps/web/src/lib/todos/simple-todo-model.ts` — list classification, ordering, and due-state rules.
- `apps/web/src/lib/todos/simple-todo-persistence.ts` — tab/custom-class state and old simple-To-Do migration reads.
- `apps/web/src/lib/todos/todo-local-store.ts` — offline queue, snapshot cache, and import markers.
- `apps/web/src/lib/todos/use-simple-todo-task-creation.ts` — task creation and old simple-To-Do migration.
- `apps/web/src/lib/hooks/use-shared-todos.ts` — automatic original Josh shared-list synchronization, device-workspace recovery and live updates.
- `apps/web/src/lib/storage/shared-todos.ts` — validated operation format and deterministic projection.
- `apps/web/src/worker/lifeos-user-with-shared-todos.ts` — authoritative persistence, tombstones, WebSocket fan-out, and best-effort legacy Josh recovery.

Josh’s To Do now uses the original global Cloudflare Durable Object across devices without login or pairing; the Worker automatically restores tasks from older device-specific workspaces. Joel and Arav remain separate. **Anyone using the Josh profile can read or change the shared list** until authentication is added. Old local cache and queue keys remain intact; other Calendar and preference data stay isolated by profile/workspace.

## Local development

Requirements: Node.js 22 and npm.

```bash
npm install
npm run dev
```

`npm run dev` builds the OpenNext Worker bundle and runs Wrangler with local Durable Object storage.

For UI-only work with Next.js fast refresh:

```bash
npm run dev:ui
```

Cloudflare-bound API routes are intentionally unavailable in UI-only mode.

Before merging or handing off a change:

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run build:worker
```

**`main` is now the canonical LifeOS branch.** `.github/workflows/ci.yml` validates pull requests targeting `main` (and the retained `clean-main` staging branch), plus explicitly requested `workflow_dispatch` reruns. It deliberately does not re-run the same full CI after a merge to `main`, because Cloudflare already builds and deploys that commit. The clean-history cutover completed on 2026-10-16 at commit `a5e41b7`. `legacy/main` is the read-only recovery snapshot of the pre-cutover production tree and should not be advanced. The documentation index has a separate `npm run docs:check` consistency check and `npm run docs:test` for its generator; stage new files before refreshing with `npm run docs:index`.

## PWA behavior

Desktop browsers run LifeOS directly. Phones and tablets are designed around the installed PWA. The service worker, install handoff, editor recovery, and native touch gestures are active parts of the current app.

The browser keeps a workspace identifier and last-known-good local state where needed for recovery/offline reads. Durable Object data remains authoritative.

## Deployment

**Production uses Cloudflare Workers Builds connected to GitHub `main`.** Merging/pushing to `main` triggers a Cloudflare build and, when it succeeds and the production deploy command is configured, an automatic deployment. Check the commit's **Workers Builds: lifeos** status in GitHub or the Cloudflare Workers production Builds page. The previously reported TypeScript build failure prevented the new version from publishing; a successful check (as on commit `9a89b7a` on 2026-10-15) means the Cloudflare production build completed successfully. This is separate from GitHub Actions validation, which runs on pull requests before merging. Older already-open browser/PWA sessions may need to reload to receive new UI.

Cloudflare production Build settings should target `joshmzamora/LifeOS` → `main`, with build command `npm run build:worker` and deploy command `npm run deploy --workspace @lifeos/web` from the repository root. The default `wrangler deploy` command should not replace the OpenNext deploy command.

To exercise the production Worker bundle locally:

```bash
npm run preview --workspace @lifeos/web
```

For an explicitly requested manual Cloudflare deployment (e.g., to recover from a Git integration issue):

```bash
npx wrangler login
npm run deploy --workspace @lifeos/web
```

Node.js 22 is pinned in `.node-version`.

### Build-minute budget

Only merge completed, validated work; each production `main` update triggers a new Cloudflare Workers build. Batch related agent changes into coherent releases rather than repeatedly merging cosmetic micro-commits. Keep normal changes in PRs so the single pre-merge GitHub CI run verifies lint, types, tests, and the Worker build. Direct pushes to `main` are discouraged because they bypass pre-merge CI.

In Cloudflare Workers > `lifeos` > Settings > Build, set Branch control to production branch `main`, turn off **Enable Preview Builds** if previews are unnecessary, and use Build watch paths (includes `*`) to exclude documentation-only files such as `docs/*`, `.github/*`, `README.md`, `AGENTS.md`, `CLAUDE.md`, and `GEMINI.md`. Dashboard settings are external to this repository and need to be verified separately; code changes alone do not toggle them. Do not filter out runtime source, package manifests, locks, scripts, or Worker configuration. Keep Cloudflare build caching enabled if available.

## Development rules

- Prefer the canonical implementation over compatibility shims or another CSS override layer.
- Application CSS enters through `apps/web/src/app/lifeos.css`, which imports ordered foundation, mobile, desktop, component, and product layers from `apps/web/src/app/styles/`. Use `.lifeos-page-title`, `.lifeos-segmented`, `.lifeos-panel`, `.lifeos-action`, and `.lifeos-field` for shared typography, tabs, panels, buttons, and inputs; do not create per-page or CSS Module files.
- Delete superseded UI generations instead of keeping multiple ways to do the same job.
- Keep browser storage access out of React render paths; client components can still be server-rendered.
- Keep scheduling deterministic and provider-independent.
- Keep imports/recovery paths explicit and backward-compatible where persisted user data depends on them.
- Add regression tests for real contracts and root causes, not source-string snapshots of old implementations.

AI agents: start with `AGENTS.md`, `docs/AI_HANDOFF.md`, and **`docs/AGENT_COORDINATION.md`**. Different ChatGPT chats must re-fetch the latest GitHub main SHA, open PRs, and check runs rather than assume their conversations are synchronized. Use `npm run agents:status` locally (set `GH_TOKEN` or `GITHUB_TOKEN` with read access for remote status) or `npm run agents:status -- --paths apps/web/src/components/gym-surface.tsx` to inspect potential collisions with open PRs. The command is read-only; `--json` produces a structured snapshot. Every pull request also gets a non-blocking, read-only source-overlap report in the GitHub Actions job summary; `npm run agents:status -- --pr <number>` generates the equivalent report on a local authenticated checkout. Or use the GitHub connector directly in ChatGPT. Report the exact commit, CI result, Cloudflare build result, and whether the installed PWA was actually verified.

AI agents: start with `AGENTS.md` and `docs/AI_HANDOFF.md`. For bug diagnosis see `docs/AI_DEBUGGING_RUNBOOK.md`; for persistence/migrations see `docs/STATE_COMPATIBILITY.md`; for checks and release verification see `docs/VALIDATION_AND_RELEASE.md`. Current product, runtime, and every-file navigation live in `docs/CURRENT_PRODUCT_CONTRACT.md`, `docs/RUNTIME_DATA_FLOW.md` and `docs/FILE_INDEX.md`. The nearest scoped `AGENTS.md` explains module-specific constraints. Cloudflare Builds deploys successful `main` commits automatically; manual agent-triggered deployments still require authorization.

## Roadmap

Potential future work should build on the existing typed command/proposal and deterministic scheduling layers instead of restoring removed UI generations. Potential additions include authenticated multi-device workspaces and additional native integrations. Calendar import currently lives in the Outlook ICS integration rather than a separate import package.

## License

[MIT](LICENSE)
