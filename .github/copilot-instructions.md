# LifeOS instructions for GitHub Copilot

Read root `AGENTS.md`, `docs/AI_HANDOFF.md`, `docs/AGENT_COORDINATION.md`, and the nearest scoped `AGENTS.md` before changing code. Fetch current `main`, inspect open PRs for overlapping source ownership, and follow `docs/FILE_INDEX.md` and `docs/CURRENT_PRODUCT_CONTRACT.md` for current architecture.

The root agent contract is authoritative; do not duplicate obsolete product assumptions or deployment instructions here. GitHub Actions CI automatically runs on PRs targeting `main`, but not again after merges; Cloudflare Workers Builds auto-builds eligible `main` pushes. No manual CI dispatch or manual deployment without user authorization. Report actual commit/PR, checks executed, CI/Cloudflare status and whether the live device version was verified.
