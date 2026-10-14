# Documentation maintenance rules

Documentation is useful only if it tracks current implementation. The root `AGENTS.md` is the first agent instruction, scoped `AGENTS.md` files describe local concerns, `docs/AI_HANDOFF.md` summarizes durable decisions, `docs/CURRENT_PRODUCT_CONTRACT.md` is current UX behavior, `docs/RUNTIME_DATA_FLOW.md` describes runtime boundaries, and `docs/FILE_INDEX.md` enumerates repository files.

When touching a feature, update **the nearest existing owner doc**, not every README with the same paragraphs. Inline JSDoc/comments should explain invariants, edge cases, data compatibility and *why*, not narrate obvious syntax. Change code tests before claiming validation; record unrun checks as unrun. Do not paste personal secrets, access tokens, private connection strings, calendar IDs or user-sensitive records into docs.

## Keeping the file index comprehensive

`docs/FILE_INDEX.md` is a navigational inventory, generated from the repository at this snapshot. For every added, moved or deleted module, update the index in the same PR. A file's one-line index label is a locator, not a behavioral guarantee; read source and tests when modifying it. Binary assets and configuration files also belong in the inventory.

## Do not reintroduce stale design instructions

Historical research in `docs/*research*.md` is background, not an active implementation contract. `docs/UI_ARCHITECTURE.md` and `docs/mobile-first-ui.md` must reference only the **single** `apps/web/src/app/lifeos.css`. If an old README says automatic CI, distributed CSS or notification-enabled UX, update or clearly mark that claim historical.

When adding, renaming or deleting files, run `npm run docs:index`, review any provisional descriptions, then run `npm run docs:check`. The index generator skips local env secrets and generated build output and keeps existing human-authored descriptions.
