# LifeOS

LifeOS is an AI-independent personal scheduling system. It keeps the schedule and its history under the user's control, while leaving room for any compatible assistant to become a client later.

This repository begins with one complete personal loop: add real events, tasks, and routines; build and apply a deterministic day plan; start and complete planned work; review the week; and keep everything in one Cloudflare Durable Object between visits.

## Principles

- **LifeOS data is the source of truth.** Models and integrations do not own the schedule.
- **The scheduler is deterministic.** Rules and optimization decide where work fits.
- **AI is an optional interface.** It can interpret intent or prepare proposals, but it is never required to use the app.
- **Imports require review.** Parsed schedules become proposals before they can change saved data.

## Current capabilities

- Install-required mobile and tablet PWA with native-feeling standalone layouts
- Today agenda with a current or next item
- Readable seven-day overview with open-time estimates
- Manual event creation, including weekly recurrence
- Manual tasks with optional due dates, estimates, and priorities
- Fixed, Flexible, and Optional scheduling types
- Unscheduled task inbox
- Reviewable deterministic Plan My Day previews and explicit plan application
- Committed task start and completion timing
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
packages/scheduler/ Deterministic scheduler contract
packages/import/    Review-first import proposal schema
```

The packages are intentionally small. The Worker serves the app and API, while each user Durable Object is the authoritative home for that user's events, tasks, routines, scheduler state, reminder state, realtime state, and audit history. MCP, AI clients, and additional services should enter through the Worker and adapt to the same core contracts instead of leaking into the product model.

## Local development

Requirements: Node.js 22 and npm.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The OpenNext development adapter supplies a local Cloudflare runtime and local SQLite Durable Object storage.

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

Import adapters belong in `packages/import`. Screenshot, PDF, and ICS readers should produce a `ScheduleImportProposal`; only a separate user-confirmation step may commit accepted items to the repository.

## Roadmap

- Skip and defer controls for committed blocks
- Plan-versus-actual history and explicit drift replanning
- Workspace authentication after the personal workflow is proven
- ICS import and export
- Screenshot and PDF schedule import
- MCP server
- Local Hermes and Ollama clients
- ChatGPT, Claude, Gemini, Grok, and other external AI clients
- Reminders and phone notifications
- Plan versus actual history
- Realtime cloud sync
- Canvas integration
- Native and mobile integrations

## Contributing

LifeOS is early and the model boundaries matter. Keep product data independent from individual AI providers, keep scheduling deterministic, and keep imported changes reviewable.

## License

[MIT](LICENSE)
