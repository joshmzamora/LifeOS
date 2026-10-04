# LifeOS

LifeOS is a model-independent, AI-powered personal coordinator. It keeps the schedule and its history under the user's control while allowing built-in rules, local models, or compatible cloud models to interpret the same conversational input.

This repository begins with one complete personal loop: add real events, tasks, and routines; build and apply a deterministic day plan; start and complete planned work; review the week; and keep everything in one Cloudflare Durable Object between visits.

## Principles

- **LifeOS data is the source of truth.** Models and integrations do not own the schedule.
- **The scheduler is deterministic.** Rules and optimization decide where work fits.
- **AI is an optional interface.** It can interpret intent or prepare proposals, but it is never required to use the app.
- **Imports require review.** Parsed schedules become proposals before they can change saved data.

## Current capabilities

- Install-required mobile and tablet PWA with native-feeling standalone layouts
- Calendar and To Do surfaces for current commitments, Personal tasks, class work, completed work, and lightweight tracking
- Universal text and browser voice composer with clarification and proposal review
- Browser-side replaceable interpreter adapters with deterministic offline fallback
- Readable seven-day overview with events and independent WorkSession blocks
- Manual event creation, including weekly recurrence
- Manual tasks with optional due dates, estimates, and priorities
- Fixed, Flexible, and Optional scheduling types
- Unscheduled task inbox
- First-class persisted WorkSessions with planned, in-progress, completed, skipped, and cancelled states
- Reviewable bounded WorkSession replanning that preserves fixed events, execution history, and unrelated days
- Conflict-targeted event invalidation that preserves unrelated WorkSessions and routine placements
- Universal provider-independent commands for task, event, routine, deletion, status, and replan intents
- Exact before/after life-change proposals with multi-entity atomic application
- Workspace-wide stale-proposal rejection, audit change sets, and conflict-safe exact Undo
- Manual forms and low-friction completion controls using the same proposal protocol as future clients
- WorkSession Start, Complete, Skip, Defer, and plan-versus-actual timing
- Requested-window Defer controls for later today, tonight, tomorrow, or an exact custom window
- Deterministic schedule-drift detection with bounded replan previews
- Durable Object alarm coordination and standards-based PWA Web Push delivery
- Actionable WorkSession notifications for Start, Complete, Skip, Move Later, and bounded Replan through the normal proposal and exact-Undo pipeline
- Deterministic morning and evening briefings for commitments, planned/completed effort, carry-forward work, and deadline risk
- Background-delivery health, test pushes, retry/backoff, expired-endpoint cleanup, and automatic installation recovery
- Editable routines, planning hours, week start, and time format
- Downloadable workspace backup and recovery-key restore across browsers
- Cloudflare Worker API with one SQLite-backed Durable Object per workspace
- IndexedDB last-known-good snapshot cache for offline reads
- Permanent CI covering install, lint, typecheck, tests, and production builds
- Typed routine, scheduler, and import-proposal foundations

No demo schedule is inserted. A fresh install starts with the real onboarding flow.

## Repository layout

```text
apps/web/           Next.js App Router PWA and Cloudflare Worker entry point
packages/core/      Domain models and persistence contract
packages/commands/  Provider-independent command and life-change proposal contracts
packages/scheduler/ Deterministic scheduler contract
packages/import/    Review-first import proposal schema
```

The packages are intentionally small. The Worker serves the app and API, while each user Durable Object is the authoritative home for that user's events, tasks, WorkSessions, routines, scheduler state, life-change proposals, exact Undo change sets, reminder state, realtime state, and audit history. The universal composer interprets input in the browser and sends only typed commands into this boundary. Forms, future MCP clients, imports, and additional services use the same protocol.

Tasks describe intent, deadline, priority, estimate, and completion. They never contain calendar blocks. WorkSessions own concrete task placement and execution history. The deterministic chunk policy targets 60-minute sessions, permits 30–90 minutes for normal chunks, balances remainders instead of creating tiny fragments, and permits one shorter final session only when the entire remaining demand is under 30 minutes. For example, 180 minutes becomes 60 + 60 + 60, while 125 minutes becomes 63 + 62.

Remaining unscheduled effort is `max(0, estimate - completed actual effort - planned/in-progress committed effort)`. Completed sessions are historical fact; skipped and cancelled sessions do not satisfy effort; replanning temporarily releases only the planned sessions it is allowed to move and then reuses their identities when possible.

## Local development

Requirements: Node.js 22 and npm.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). This command builds the exact OpenNext Worker bundle and starts Wrangler with local SQLite Durable Object storage, so the normal data flows work like production.

For UI-only work with Next.js fast refresh, use `npm run dev:ui`. Cloudflare-bound API routes are intentionally unavailable in that mode; use the default `npm run dev` whenever testing data, persistence, notifications, or integrations.

Before sending a change:

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run build:worker
```

Until authentication exists, the browser stores a randomly generated workspace key plus an IndexedDB last-known-good snapshot for offline reading. The Durable Object remains authoritative and writes are never accepted by the cache. Use **Settings → Download backup** before clearing site data or moving browsers. That private backup contains the recovery key needed to reconnect to the same Durable Object.

Desktop browsers open LifeOS normally. Phones and tablets use the browser only as an installation screen, then open the scheduler from the installed Home Screen app. iPhone and iPad follow **Share -> Add to Home Screen -> Open as Web App**; supported Android browsers offer a native **Install LifeOS** action with browser-menu instructions as a fallback. A short-lived, same-site handoff cookie carries the private workspace key into the installed app because mobile operating systems do not copy local storage during installation.

The composer defaults to LifeOS's deterministic built-in understanding, so no model account or connection is required. **Settings → Coordinator** can optionally connect a local, network, or hosted model through a compatible chat endpoint. LifeOS validates the connection details and can check the connection without sending workspace data. Endpoint and model preferences stay in browser local storage; the optional API key stays in session storage and is sent directly from the browser to that endpoint. During normal interpretation the connected model receives the current message plus relevant task, event, and WorkSession names and timing, but never the workspace recovery key. The raw conversation and provider credential are not persisted in the Durable Object. If the configured model is unavailable and built-in rules understand the request, LifeOS falls back automatically. Signed-in assistant tabs and browser-native runtimes require a dedicated browser handoff; they do not receive LifeOS access automatically.

Background notifications require VAPID keys. Generate one key pair once, copy `.dev.vars.example` to `.dev.vars` for local Worker testing, and never commit the private key:

```bash
npx web-push generate-vapid-keys
```

Configure production secrets with `wrangler secret put VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT`. `VAPID_SUBJECT` should be a `mailto:` or HTTPS contact. Once configured, **Settings → Coordinator → Enable on this device** subscribes the installed PWA. Disconnecting one installation does not disable other connected devices. The Durable Object maintains one next alarm, revalidates authoritative state before every delivery, retries transient failures with bounded backoff, removes expired endpoints, and reconciles reminders as part of each applied or undone plan-change request. If alarm reconciliation itself fails, LifeOS preserves the exact Apply/Undo receipt, records the degraded state, and schedules a durable retry. The installed app refreshes a replaced browser subscription when it next opens; Settings shows whether delivery is operational, the next background check, and recent delivery failures.

Background delivery is deliberately bounded for this single-user phase: each workspace supports up to five connected installations, only recognized browser Web Push services are accepted, test pushes have a short cooldown, and each alarm processes a bounded batch. These limits keep a workspace from becoming an open outbound-request relay while authentication remains deferred.

Morning and evening briefings are generated from LifeOS facts rather than a model. Their local clock times follow the IANA time zone of the most recently opened connected LifeOS installation and are reconciled when that app resumes in a different time zone. The single-user workspace currently maintains one background time zone, so opening connected installations in different zones is last-active-device wins. A briefing may recommend reviewing a replan, but no notification or alarm silently moves work.

Notification buttons carry only bounded, non-secret action context into the installed app: notification kind, WorkSession ID, delivery ID, issuance time, and state/version fingerprints used to reject stale clicks. The service worker never calls mutation APIs. Once LifeOS is active, the normal workspace-aware client refreshes authoritative state, creates a typed command, requests a proposal, applies only actions allowed by proposal risk, and exposes the resulting exact Undo. Move Later opens the existing defer controls; Replan always shows the deterministic bounded preview when confirmation is required.

To exercise the exact production Worker bundle locally:

```bash
npm run preview --workspace @lifeos/web
```

Before the first deployment, sign in with Wrangler. The declarative `exports` entry in `wrangler.jsonc` provisions the SQLite Durable Object namespace on deploy.

```bash
npx wrangler login
npm run deploy --workspace @lifeos/web
```

For Cloudflare Workers Builds, keep the repository root as the root directory, set the build command to `npm run build:worker`, and set the deploy command to `npm run deploy --workspace @lifeos/web`. Node.js 22 is pinned in `.node-version`; the scripts separate OpenNext bundling from publishing so the Worker is built exactly once.

## Architecture ahead

Scheduler changes belong in `packages/scheduler`. The scheduler runs through the Worker against the workspace Durable Object, accepts LifeOS data plus explicit user rules, and returns the same plan for the same input. AI integrations may explain, collect, or propose, but they should not become the scheduling engine.

Command and life-change proposal contracts belong in `packages/commands`. Commands describe intent; proposals contain the exact validated before/after transition. Input clients may interpret fuzzy intent, but only LifeOS resolves entities, validates constraints, produces canonical mutations, requests deterministic schedule evaluation, and commits approved changes atomically. Provider clients never write directly to storage.

Import adapters belong in `packages/import`. Screenshot, PDF, and ICS readers should become specialized command interpreters that feed the same LifeOS proposal and confirmation path.

## Roadmap

- Attachment-backed screenshot, PDF, and ICS interpretation plus ICS export
- MCP server over the same command/proposal contracts
- Richer on-device model runtimes beyond compatible HTTP endpoints
- User-defined automatic-execution policies for additional reversible coordinator actions
- Workspace authentication after the personal workflow is proven
- Realtime cloud sync
- Canvas integration
- Native and mobile integrations

## Contributing

LifeOS is early and the model boundaries matter. Keep product data independent from individual AI providers, keep scheduling deterministic, and keep imported changes reviewable.

## License

[MIT](LICENSE)
