# Next.js app/routes scope

Follow root `AGENTS.md` and `apps/web/AGENTS.md`. `layout.tsx` owns document metadata, early appearance/standalone detection and the single `lifeos.css` import; `page.tsx` mounts app and global PWA helpers. Route handlers in `api/` forward or normalize requests; preserve profile/workspace header validation and authorization boundaries. Never bypass the Durable Object's authoritative data operations just to make UI appear faster. Avoid new CSS imports, notification push handlers and redundant page-level loading waterfalls. See `docs/RUNTIME_DATA_FLOW.md`.
