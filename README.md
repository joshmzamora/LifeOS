# LifeOS

LifeOS is an AI-independent personal scheduling system. It keeps the schedule and its history under the user's control, while leaving room for compatible assistants to become clients later.

The current product loop supports real events and tasks, scheduling flexibility, Today and Week views, an unscheduled inbox, authenticated ownership, and one authoritative SQLite-backed Cloudflare Durable Object per LifeOS user.

## Principles

- **LifeOS data is the source of truth.** Models and integrations do not own the schedule.
- **The scheduler is deterministic.** Rules and optimization decide where work fits.
- **AI is an optional interface.** It may interpret intent or prepare proposals, but it is not required to use LifeOS.
- **Imports require review.** Parsed schedules become proposals before they can change saved data.
- **Ownership is server-derived.** Browser-supplied workspace or owner IDs never select authenticated LifeOS data.

## Current capabilities

- Mobile-first installable PWA shell
- Better Auth sessions with Google OAuth
- Cloudflare D1-backed identity/session records
- Deterministic authenticated user-to-Durable-Object routing
- One SQLite-backed `LifeOSUser` Durable Object per authenticated user
- Today agenda and seven-day overview
- Manual event creation, including weekly recurrence
- Manual tasks with optional due dates, estimates, and priorities
- Fixed, Flexible, and Optional scheduling types
- Unscheduled task inbox and task completion
- IndexedDB last-known-good snapshot cache isolated by authenticated user ID
- One-time migration from the pre-authentication `lifeos.workspace` browser key
- Typed routine, scheduler, and import-proposal foundations

## Repository layout

```text
apps/web/           Next.js App Router PWA, auth/API routes, and Cloudflare Worker entry point
packages/core/      Domain models and persistence contract
packages/scheduler/ Deterministic scheduler contract
packages/import/    Review-first import proposal schema
```

The Worker serves the application and API. Better Auth stores identity and revocable session records in the `AUTH_DB` D1 database. The authenticated Better Auth user ID is converted server-side to `lifeos:user:v1:<user-id>` and passed to `LIFEOS_USERS.idFromName(...)`; the browser never supplies that ownership selector. Each resulting Durable Object is the authoritative home for that user's LifeOS data.

The old `lifeos.workspace` localStorage value is no longer accepted by `/api/data`. It is read only by the one-time authenticated `/api/migrate/legacy-workspace` flow, which claims a legacy object for one user, transfers its persisted state into the authenticated object, and then removes the browser key after success.

## Local development

Requirements: Node.js 22 and npm.

```bash
npm install
cp apps/web/.dev.vars.example apps/web/.dev.vars
npm run dev
```

Configure these values in `apps/web/.dev.vars` (and `.env.local` if your local Next/OpenNext mode needs process-environment fallbacks):

```text
BETTER_AUTH_SECRET=<at least 32 random bytes>
BETTER_AUTH_URL=http://localhost:3000
GOOGLE_CLIENT_ID=<Google OAuth client ID>
GOOGLE_CLIENT_SECRET=<Google OAuth client secret>
```

For the local Google OAuth client, authorize this redirect URI:

```text
http://localhost:3000/api/auth/callback/google
```

The OpenNext development adapter supplies the Cloudflare runtime, local D1 storage, and local SQLite Durable Object storage. Better Auth runs its built-in database migrations against `AUTH_DB` before the first auth/session request in a Worker isolate.

Before sending a change:

```bash
npm test
npm run typecheck
npm run lint
npm run build
npm run build:worker
```

To exercise the production Worker bundle locally:

```bash
npm run preview --workspace @lifeos/web
```

## Production deployment

A real Cloudflare D1 database and Google OAuth application are external deployment prerequisites.

1. Authenticate Wrangler:

   ```bash
   npx wrangler login
   ```

2. Create the production auth database:

   ```bash
   npx wrangler d1 create lifeos-auth
   ```

3. Replace the placeholder `database_id` for `AUTH_DB` in `apps/web/wrangler.jsonc` with the ID returned by Wrangler.

4. Configure the Worker values/secrets:

   ```bash
   npx wrangler secret put BETTER_AUTH_SECRET --config apps/web/wrangler.jsonc
   npx wrangler secret put GOOGLE_CLIENT_ID --config apps/web/wrangler.jsonc
   npx wrangler secret put GOOGLE_CLIENT_SECRET --config apps/web/wrangler.jsonc
   npx wrangler secret put BETTER_AUTH_URL --config apps/web/wrangler.jsonc
   ```

   `BETTER_AUTH_URL` must be the final HTTPS origin of the deployed LifeOS Worker.

5. Configure the Google OAuth application's production redirect URI:

   ```text
   https://<lifeos-domain>/api/auth/callback/google
   ```

6. Build and deploy:

   ```bash
   npm run build:worker
   npm run deploy --workspace @lifeos/web
   ```

For Cloudflare Workers Builds, keep the repository root as the root directory, use `npm run build:worker` as the build command, and `npm run deploy --workspace @lifeos/web` as the deploy command. Node.js 22 is pinned for the repository.

No OAuth secret, Better Auth secret, D1 database ID, or authenticated user ID should be placed in client code or used as a browser-controlled ownership selector.

## Architecture ahead

The scheduler implementation belongs in `packages/scheduler`. It should run through the Worker against the authenticated user's Durable Object, accept LifeOS data plus explicit user rules, and return the same plan for the same input. AI integrations may explain, collect, or propose, but they should not become the scheduling engine.

Import adapters belong in `packages/import`. Screenshot, PDF, and ICS readers should produce a `ScheduleImportProposal`; only a separate user-confirmation step may commit accepted items to the repository.

## Roadmap

- Deterministic automatic scheduling and time blocking
- Screenshot and PDF schedule import
- ICS import and export
- MCP server
- Local and external AI clients
- Reminders and phone notifications
- Plan versus actual history
- Realtime cloud sync
- Native and mobile integrations

## License

[MIT](LICENSE)
