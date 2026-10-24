# GitHub automation and collaboration scope

Follow root `AGENTS.md` and `docs/AGENT_COORDINATION.md`. The canonical `.github/workflows/ci.yml` runs automatically on pull requests targeting `main` and `clean-main` and supports `workflow_dispatch`; post-merge pushes are intentionally not revalidated in GitHub Actions because Cloudflare builds production. Do not manually dispatch it without user authorization. Cloudflare Workers Builds independently auto-builds/deploys successful eligible `main` pushes; do not run a manual deployment without authorization. Check the actual workflow/check runs for a specific commit before asserting status.

Open pull requests, including drafts, track active parallel work. Old branches without an open PR do not establish current work. PR descriptions should record scope, owned files, verification and handoff. Never publish secrets or private chat transcripts in GitHub artifacts.
