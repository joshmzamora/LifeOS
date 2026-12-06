# GitHub automation and collaboration scope

Follow root `AGENTS.md` and `docs/AGENT_COORDINATION.md`. Do not add or run GitHub Actions workflows. Run applicable local checks before merging. Cloudflare Workers Builds independently auto-builds/deploys successful eligible `main` pushes; do not run a manual deployment without authorization. Verify the actual Cloudflare check before asserting deployment status.

Open pull requests, including drafts, track active parallel work. Old branches without an open PR do not establish current work. PR descriptions should record scope, owned files, verification and handoff. Never publish secrets or private chat transcripts in GitHub artifacts.
