# Documentation maintenance rules

Documentation is useful only if it tracks current implementation. The root `AGENTS.md` is the first agent instruction, scoped `AGENTS.md` files describe local concerns, `docs/AI_HANDOFF.md` summarizes durable decisions, `docs/CURRENT_PRODUCT_CONTRACT.md` is current UX behavior, `docs/RUNTIME_DATA_FLOW.md` describes runtime boundaries, and `docs/FILE_INDEX.md` enumerates repository files.

When touching a feature, update **the nearest existing owner doc**, not every README with the same paragraphs. Inline JSDoc/comments should explain invariants, edge cases, data compatibility and *why*, not narrate obvious syntax. Change code tests before claiming validation; record unrun checks as unrun. Do not paste personal secrets, access tokens, private connection strings, calendar IDs or user-sensitive records into docs.

## Keeping the file index comprehensive

`docs/FILE_INDEX.md` is a navigational inventory, generated from the repository at this snapshot. For every added, moved or deleted module, update the index in the same PR. A file's one-line index label is a locator, not a behavioral guarantee; read source and tests when modifying it. Binary assets and configuration files also belong in the inventory.

## Do not reintroduce stale design instructions

Superseded contracts, research and audits live in `docs/archive/`. They are background, not an active implementation contract; move a document there when it stops describing current behavior instead of leaving it beside the live docs. `docs/UI_ARCHITECTURE.md` must reference only the **single** `apps/web/src/app/lifeos.css` entrypoint.

`docs/CURRENT_PRODUCT_CONTRACT.md` describes current behavior only: when behavior changes, rewrite the affected statement in place and add a dated entry to `docs/DECISIONS.md` explaining why. Never append a section that "supersedes" earlier text. If an old README says automatic CI, distributed CSS or notification-enabled UX, update or clearly mark that claim historical.

When adding, renaming or deleting files, **stage changes in Git first** and run `npm run docs:index`, review every provisional description, then run `npm run docs:check`. Run `npm run docs:test` if changing the generator. The index reads Git-tracked files only, ignoring untracked drafts, local env files, and build output. It preserves authored descriptions and fails checks on unreviewed new-file placeholders. `docs/AI_DEBUGGING_RUNBOOK.md` handles diagnosis, `docs/STATE_COMPATIBILITY.md` covers migrations, and `docs/VALIDATION_AND_RELEASE.md` defines truthful verification/release reporting.
