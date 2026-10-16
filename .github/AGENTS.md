# GitHub automation scope

Follow root `AGENTS.md`. `workflows/ci.yml` is intentionally manual-only (`workflow_dispatch`) to control CI usage. Do not enable push/PR-triggered workflows or trigger a workflow just to confirm a documentation change without an explicit request. Repository merges do not imply tests ran. Note exact executed checks and their outcomes in PRs. Deployment is always manual and user-controlled.
