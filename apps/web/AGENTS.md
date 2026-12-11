<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## LifeOS instructions

Keep the generated Next.js block above. Inherit `../../AGENTS.md`, read `../../docs/AI_HANDOFF.md` and the nearest `src/**/AGENTS.md` before edits. App CSS enters only through `src/app/lifeos.css`. Agents never deploy manually (Cloudflare Workers Builds deploys `main`; GitHub Actions is not used, so run the checks in `docs/VALIDATION_AND_RELEASE.md` locally). No push notifications. iPhone end-to-end tests live in `e2e/` (`npm run test:e2e`).
