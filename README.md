# Pod

Pod (the repository, Worker and saved data keep its earlier name, LifeOS) is an AI-independent personal scheduling and task system built with Next.js and Cloudflare Workers. The app keeps calendar data, tasks, routines, WorkSessions, and profile-specific state under LifeOS control; deterministic application logic owns scheduling and mutations.

**Try it:** [the website](https://lifeos.joshmzamora27.workers.dev/get) has a demo and 18 Home Screen icons to choose from.

## Current product

Pod is used mostly as an installed iPhone PWA, with a desktop layout as well. Josh, Joel and Arav start with the same five customizable tabs:

- **Events** — what is worth going to on campus and around Dallas, with I'm in for the suite and a tap to add it to your own calendar.
- **Gym** — Choose a routine or an empty workout, edit weights and reps in the list, then check off each set. Focus mode shows one lift at a time. History, progress and Rec Center West hours are available from Gym.
- **Chores** — Simple checklist or Detailed shared suite rotation, shared added chores and each roommate's private chores.
- **Dining** — Dining Hall West menus and open status.
- **Tide** — an orca the three roommates look after together: chores feed it, workouts train it, and its home grows with every weekly goal they meet (`docs/ORCA.md`).

The round button at the top right is the current profile. It opens Profiles, which also holds **Tide**, **Campus hours**, **Settings** (tabs, layouts, colors, routines, calendar, devices), UT Dallas links and Appearance.

Desktop shows the same destinations in a sidebar. The current behavior contract is `docs/CURRENT_PRODUCT_CONTRACT.md`; `docs/UI_ARCHITECTURE.md` maps the screen to its files.

There is intentionally no My Calendar week view, More page, Today, Inbox, Coordinator, Notes, Plan Day, browser-assistant bridge, notification or workspace-backup UI in the current product. Do not route new work through those retired generations unless the product explicitly brings one back.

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

Josh’s To Do now uses the original global Cloudflare Durable Object across devices without login or pairing; the Worker automatically restores tasks from older device-specific workspaces. Joel and Arav each have the same kind of list of their own. By default, anyone using a profile can read or change its list. The [optional To Do lock](docs/PROFILE_LOCK.md) protects a list independently of profile selection. Old local cache and queue keys remain intact; other Calendar and preference data stay isolated by profile/workspace.

## Local development

Requirements: Node.js 22 and npm.

```bash
npm ci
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
npm run docs:check
npm run lint
npm run typecheck
npm test
npm run build:worker
```

**`main` is the canonical LifeOS branch.** GitHub Actions is not used. Run the applicable local checks in `docs/VALIDATION_AND_RELEASE.md` before merging; Cloudflare Workers Builds independently builds and deploys `main`. The clean-history cutover completed on 2026-10-16 at commit `a5e41b7`. The pre-cutover production tree is preserved read-only as the `legacy-main-2026-10-15` tag. The documentation index has a separate `npm run docs:check` consistency check and `npm run docs:test` for its generator; stage new files before refreshing with `npm run docs:index`.

## PWA behavior

Desktop browsers run LifeOS directly. Phones and tablets are designed around the installed PWA. The service worker, install handoff, editor recovery, and native touch gestures are active parts of the current app.

The browser keeps a workspace identifier and last-known-good local state where needed for recovery/offline reads. Durable Object data remains authoritative.

## Deployment

**Production uses Cloudflare Workers Builds connected to GitHub `main`.** Merging/pushing to `main` triggers a Cloudflare build and, when it succeeds and the production deploy command is configured, an automatic deployment. Check the commit's **Workers Builds: lifeos** status in GitHub or the Cloudflare Workers production Builds page. A successful check means the Cloudflare production build completed. Validation is performed locally before merging; no GitHub Actions jobs are needed. Older already-open browser/PWA sessions may need to reload to receive new UI.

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

Only merge completed, validated work; each production `main` update triggers a new Cloudflare Workers build. Batch related agent changes into coherent releases rather than repeatedly merging cosmetic micro-commits. Keep normal changes in PRs and run the applicable local validation commands before merging.

In Cloudflare Workers > `lifeos` > Settings > Build, set Branch control to production branch `main`, turn off **Enable Preview Builds** if previews are unnecessary, and use Build watch paths (includes `*`) to exclude documentation-only files such as `docs/*`, `.github/*`, `README.md`, `AGENTS.md`, `CLAUDE.md`, and `GEMINI.md`. Dashboard settings are external to this repository and need to be verified separately; code changes alone do not toggle them. Do not filter out runtime source, package manifests, locks, scripts, or Worker configuration. Keep Cloudflare build caching enabled if available.

## Development rules

- Prefer the canonical implementation over compatibility shims or another CSS override layer.
- `apps/web/src/app/lifeos.css` is the only stylesheet (see `docs/DESIGN_SYSTEM.md`)
- Delete superseded UI generations instead of keeping multiple ways to do the same job.
- Keep browser storage access out of React render paths; client components can still be server-rendered.
- Keep scheduling deterministic and provider-independent.
- Keep imports/recovery paths explicit and backward-compatible where persisted user data depends on them.
- Add regression tests for real contracts and root causes, not source-string snapshots of old implementations.

## AI agents

Start every session with `AGENTS.md` (Claude reads it through `CLAUDE.md`, Gemini through `GEMINI.md`, Copilot through `.github/copilot-instructions.md`), then `docs/AI_HANDOFF.md` and `docs/AGENT_COORDINATION.md`. Re-fetch the live `main` SHA, open PRs and check runs; separate chats never share state. `npm run agents:status -- --paths <file>` reports overlaps with open PRs (read-only; needs `GH_TOKEN` for the private repo). Report the exact commit, local validation result, Cloudflare build result, and whether the installed PWA was actually verified.

Branches are short-lived. Delete merged PR branches using GitHub's native branch deletion option or manually after checking that the branch has not moved and is not used by an open PR. An existing branch with no open PR is not active work.

## Roadmap

The ordered list of what to do next, with steps and a finish line for each, is `docs/NEXT_STEPS.md`.

Potential future work should build on the existing typed command/proposal and deterministic scheduling layers instead of restoring removed UI generations. Potential additions include authenticated multi-device workspaces and additional native integrations. Calendar import currently lives in the Outlook ICS integration rather than a separate import package.

## License

[MIT](LICENSE)
