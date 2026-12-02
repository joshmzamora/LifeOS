# LifeOS agent workflow

**Every AI session starts here.** For parallel agents or separate ChatGPT chats, read `docs/AGENT_COORDINATION.md` and fetch the current GitHub `main` SHA, open PRs and checks; never treat another chat's history or a stale document as live project status. Then read `docs/AI_HANDOFF.md`, `docs/CURRENT_PRODUCT_CONTRACT.md`, `docs/RUNTIME_DATA_FLOW.md` and the relevant path in `docs/FILE_INDEX.md`. For bugs, follow `docs/AI_DEBUGGING_RUNBOOK.md`; for persistence changes, `docs/STATE_COMPATIBILITY.md`; for verification/release, `docs/VALIDATION_AND_RELEASE.md`. For scoped work read the nearest `AGENTS.md`. Code/tests override obsolete historical research. Update the relevant docs as part of feature changes.

**Do not manually initiate deployments or manually dispatch GitHub workflows unless explicitly requested.** `main` is the canonical development/production branch; GitHub Actions CI validates pull requests before merge, and Cloudflare Workers Builds deploys successful `main` pushes. Do not duplicate full GitHub CI after merges. `main` is the only long-lived branch. The pre-2026-10-16 history is preserved read-only as the `legacy-main-2026-10-15` tag (formerly the `legacy/main` branch); never base work on it. Verify the reviewed PR's CI and the production commit's **Workers Builds: lifeos** check before claiming a production version is published; post-merge `main` intentionally has no duplicate GitHub Actions run. Do not claim local tests were run when they were not.

Agent entrypoints: root `CLAUDE.md` imports this for Claude, `GEMINI.md` links here, and `.github/copilot-instructions.md` links here for Copilot. AI tools vary in whether they auto-read these files; explicitly open them at session start.

This file is the persistent working contract for Codex and other coding agents in this repository. The goal is high-quality changes with minimal repeated context, tool calls, and implementation churn.

## Cross-agent work and status

- Follow `docs/AGENT_COORDINATION.md` for short-lived agent branches, draft PR ownership, avoiding overlap, and the shared ChatGPT completion report. Open PRs indicate current work; old `agent/*` branches alone do not.
- **Scheduled or self-directed runs** work only from open GitHub issues labeled `agent-ready`, one open autonomous PR at a time, never a direct `main` push. With no such issue, change nothing. See "Autonomous and scheduled runs" in `docs/AGENT_COORDINATION.md`.
- Each session rechecks the latest GitHub `main` and current open PRs before modifying overlapping code; recheck the specific submitted SHA and its CI/Cloudflare checks before reporting completion. `npm run agents:status -- --paths <file[,file]>` checks for open-PR overlaps and a moving `main` locally when GitHub credentials are available. The ChatGPT GitHub connector can retrieve the same facts directly.
- Every PR also gets a read-only, non-blocking GitHub Actions overlap summary: direct file overlaps and related source-owner changes are **review hints**, not guaranteed conflicts. Verify PR head and upstream state again before merge.
- Use `main` only for canonical production code; never force-push it or mistake successful GitHub commit for deployed/served production. Parallel changes default to a branch and PR. Do not delete another agent's branch as part of status cleanup.
- Report exact commit/PR, checks actually executed, CI and Cloudflare status, and whether the live PWA was verified; never imply different ChatGPT chats automatically share state.

## Default operating mode

- Prefer one coherent investigation and implementation pass over many micro-iterations.
- Keep scope tied to the user's requested outcome. Do not opportunistically refactor unrelated surfaces.
- Treat "keep fixing bugs" or similar broad follow-ups as one bounded regression pass over the surfaces affected by the current change.
- Preserve quality: efficiency comes from batching and better diagnosis, not from skipping necessary reasoning or validation.

## Before editing

- Read only the files needed to understand the requested surface and its direct dependencies.
- For behavioral bugs, reproduce or trace the failing path before changing code. Follow the event/state/data flow until there is a concrete root-cause hypothesis.
- For visual/CSS work, identify the canonical owner of the affected styles and inspect relevant import/cascade order before editing.
- Do not create a new override/refinement stylesheet when an existing canonical owner can express the change.
- If a deployed/PWA issue is reported after a fix, verify that the browser is actually serving the expected revision before making another code change. Check service-worker/cache/version mismatch as a delivery problem, not automatically as an application bug.

## Implementation

- Batch logically related edits in the working tree. Do not commit intermediate attempts, partial fixes, wiring steps, or cache-refresh-only stages unless they are independently valuable changes.
- Aim for 1-3 logical commits per user goal. A single UI improvement should not become a chain of tiny "polish", "wire", "load", or "refresh" commits.
- Prefer fixing the canonical implementation over adding another compatibility shim or CSS layer.
- Remove obsolete ownership/override code when the new fix makes it unnecessary, but avoid broad cleanup unrelated to the task.
- For a bug, fix the root cause before polishing symptoms around it.
- Do not repeatedly reread or re-search files already understood unless new evidence invalidates the current diagnosis.

## CSS ownership

`apps/web/src/app/lifeos.css` is the single root entrypoint imported by
`apps/web/src/app/layout.tsx`. It imports six ordered ownership layers:
`styles/foundation.css`, `styles/mobile.css`, `styles/desktop.css`,
`styles/components.css`, `styles/product.css`, and `styles/glass.css`.
Preserve that order unless the cascade is deliberately redesigned.

- Use `.lifeos-page-title` for primary destination headings and
  `.lifeos-segmented` for tab/segmented control surfaces; adjust the shared
  `--lifeos-page-title-*` and `--lifeos-segment-*` tokens to change them
  consistently throughout the application.
- Use `.lifeos-panel`, `.lifeos-action`, and `.lifeos-field` for reusable
  panel, button, and input presentation. Their tokens come from the same theme
  as Calendar, Gym, Settings, and the rest of the product. Do not recreate
  these visual declarations in each component.
- Put foundation/tokens/shared cross-view rules in `foundation.css`, phone and
  installed-mobile rules in `mobile.css`, desktop/theme rules in `desktop.css`,
  shared component families in `components.css`, and late product/view-specific
  rules in `product.css`.
- `glass.css` is last and owns the **phone-only iOS Liquid Glass material**:
  `--glass-*` tokens, the ambient backdrop, iOS type, and the glass shape of
  the dock, To Do, Dining, Upcoming, More and Gym. Read `docs/LIQUID_GLASS.md`
  before touching phone presentation. Put phone material changes there; keep
  layout, behavior and desktop presentation with their existing owners.
- `apps/web/src/components/lifeos-style-classes.ts` contains TypeScript mappings
  for existing namespaced component classes. It is not a stylesheet.
- Do not create `*.module.css`, per-page stylesheets, CSS-in-JS substitutes,
  or extra override stacks. Add a new CSS file only for a real ownership boundary
  and import it from the root entrypoint in an intentional order.
- Never resurrect `globals.css`, `shared-presentation.css`, `mobile-first.css`,
  `desktop-web.css`, `desktop-calendar-outlook-final.css`, or `dark-theme.css`
  as independent legacy layers.
- Keep responsive and reduced-transparency/reduced-motion behavior; don't flatten
  functional calendar, gym, or task layout merely to share appearance.
- Update the stylesheet ownership contract test when changing layer boundaries.

## Live product surface

The current top-level views are `week`, `upcoming`, `todo`, `roommates`, `utd`, `more`, and `settings`.

Do not recreate the retired Today, Inbox, Coordinator, Notes, Plan Day, browser-bridge, alternate mobile-navigation, or backup UI generations unless the product explicitly chooses to restore one. If a new feature replaces an existing surface, remove the old owner and its contract tests/styles in the same change instead of leaving parallel implementations.

## To Do architecture

The To Do destination opens a private rich-text document. Its editor, toolbar and sync live in `todo-document-editor.tsx`, `todo-document-tools.tsx`, and `todo-document-session.ts`. File → Open task lists opens the scheduler-backed lists. Keep changes to those lists in the layer that owns the behavior:

- `apps/web/src/components/simple-todo-view.tsx`: presentation and interaction state only. Do not add persistence-format parsing or sorting rules here.
- `apps/web/src/components/todo-task-composer.tsx`: inline checklist entry under each class/list, Enter/Shift+Enter, submission feedback, and drafts retained when filtering. Keep sections mounted (hidden when filtered) to preserve drafts; no separate top quick-add bar.
- `apps/web/src/lib/todos/todo-draft.ts`: multiline title validation and sequential local queueing. After a partial failure, retain only the unsaved suffix so retry cannot duplicate acknowledged tasks.
- `apps/web/src/lib/todos/simple-todo-model.ts`: canonical task-list metadata, Personal/Class classification, ordering, and due-state rules.
- `apps/web/src/lib/todos/simple-todo-persistence.ts`: local UI preferences, custom classes, and the pre-shared-To-Do browser migration format.
- `apps/web/src/lib/todos/todo-local-store.ts`: profile-scoped offline queue, snapshot cache, and import markers. Physical legacy key names stay stable here.
- `apps/web/src/lib/todos/use-simple-todo-task-creation.ts`: task creation plus migration from the old simple-To-Do browser state.
- `apps/web/src/lib/hooks/use-shared-todos.ts`: synchronization orchestration and live updates. Josh uses the original known shared task workspace on all devices (intentionally without login); other profiles remain isolated. The server restores newer per-device Josh lists before accepting a shared read/write. Browser storage must be resolved lazily, never during React render.
- `apps/web/src/lib/storage/shared-todos.ts`: validated shared-operation format and deterministic projection of operations onto task snapshots.
- `apps/web/src/worker/lifeos-user-with-shared-todos.ts`: authoritative Durable Object persistence, tombstones, WebSocket fan-out, and one-time legacy Josh-list recovery.

Important compatibility rules:

- Tasks without a list marker remain Personal for backward compatibility.
- Named personal lists use `personal:<encoded name>` markers. Recover populated list names from synced tasks; empty list preferences stay profile-scoped. Do not change existing Personal or academic markers.
- Unknown list markers must not be silently reassigned to Personal.
- The physical browser keys containing `shared-josh-todos` are legacy key names and must remain stable unless a deliberate storage migration is added.
- Profile switches reload the app, so a mounted shared-To-Do hook intentionally keeps one fixed profile/workspace scope.
- Legacy Josh-list recovery is best-effort. Recovery failure must never block reads or writes to the current Personal list.
- The removed `TodoView`, `TodoSurface`, Today task-list stack, and `PlanDaySheet` are obsolete generations. Do not recreate or route new work through them.

## Validation

- Turn the request into a small acceptance matrix before implementation: relevant views/surfaces, themes, breakpoints, and critical interactions.
- Run focused tests/checks for the affected area while developing. Run broader checks once at the end when the size or risk of the change warrants them.
- For UI work, perform one integrated browser verification pass after the batched implementation rather than a browser roundtrip after every declaration.
- If the first implementation appears not to work in a deployed build, verify revision/cache/service-worker state before editing the implementation again.
- Add or update regression tests for the root cause and important contracts, not for every intermediate implementation step.

## PWA and cache discipline

- Treat service-worker/cache invalidation separately from feature logic.
- Do not bump cache/version identifiers repeatedly during one task. Make the implementation stable first, then perform the required final cache/version update once.
- When debugging production-only behavior, distinguish "wrong code served" from "current code is wrong" before patching.

## Documentation maintenance

Maintain `docs/FILE_INDEX.md` for newly **staged** or moved files (`git add` first; then `npm run docs:index`, review provisional descriptions, `npm run docs:check`; use `npm run docs:test` when changing the index generator). The index uses Git-tracked paths only, not scratch files. Add small module comments explaining non-obvious contracts, not repetitive syntax. Update `docs/CURRENT_PRODUCT_CONTRACT.md` for UX changes and `docs/RUNTIME_DATA_FLOW.md` for storage, network or scheduling changes. Old research docs do not authorize restoring retired features. See `docs/DOCUMENTATION_MAINTENANCE.md`.

## Completion

Before finishing a task:

1. Review the final diff as one coherent change.
2. Confirm the acceptance matrix is satisfied.
3. Confirm there are no accidental unrelated edits.
4. Commit the completed logical change(s), not the agent's investigation history.
5. Report remaining uncertainty only when it is real and actionable.

When a task is genuinely tiny, keep this process tiny too. Do not create process overhead for a one-line, low-risk fix.
