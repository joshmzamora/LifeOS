# Cross-agent coordination and truthful ChatGPT status

This file is the shared protocol for independent ChatGPT conversations, Codex agents, GitHub Copilot and other assistants working on **joshmzamora/LifeOS**. It is not a transcript store. Separate chats do not automatically share messages, memory, uncommitted work, or tool state. **Fresh GitHub facts**, rather than statements made in another chat, are the shared evidence.

## Source-of-truth order

1. **Current GitHub `main` SHA and source files** for merged behavior. Local or conversation copies may lag. Production is not necessarily at this SHA.
2. **Open GitHub pull requests and their diffs** for *in-progress* changes. Draft PRs count; old unmerged branches without an open PR are not evidence that a feature is actively being built.
3. **GitHub Actions `validate` on the reviewed PR head SHA**, followed by the **Cloudflare `Workers Builds: lifeos` check on the resulting `main` SHA**, for CI/build outcomes. Duplicate post-merge GitHub Actions CI is intentionally disabled. Pending, missing and failed are different.
4. **Deployed/served revision** for claims about the app actually seen by users, including PWA/service-worker caching. Cloudflare check success does not prove an old installed client has refreshed.
5. `AGENTS.md`, `docs/AI_HANDOFF.md`, `docs/CURRENT_PRODUCT_CONTRACT.md`, `docs/RUNTIME_DATA_FLOW.md`, `docs/FILE_INDEX.md`, nearest scoped `AGENTS.md` for policies and ownership. If text contradicts source or CI configuration, investigate and correct the instructions.

Do not commit a supposedly live status table or "latest deployed SHA" to this document. That immediately becomes stale as multiple agents push.

## Every new agent session: read → coordinate → change → verify → report

1. Read root `AGENTS.md`, this file, `docs/AI_HANDOFF.md`, and relevant scoped/source documents. Re-fetch GitHub `main` when beginning work; record its SHA and capture time. If working locally, run `npm run agents:status` (with `GH_TOKEN` or `GITHUB_TOKEN` for the private repo); use `npm run agents:status -- --paths apps/web/src/components/gym-surface.tsx` for a live scope check. ChatGPT agents with a GitHub connector must fetch the equivalent live GitHub data; do not assume a local CLI or token exists.
2. Inspect **all open PRs**, their descriptions and changed paths before editing. If another PR touches your source owner, coordinate through that PR or work on a non-overlapping change. Example: an active Gym PR means a new Gym redesign should not silently be merged over it. The branch list can contain old experiments; do not equate branch existence with current ownership.
3. On every PR, GitHub Actions runs a read-only **parallel-agent preflight** before validation: it uses the current PR file list, checks every open PR for exact-file and source-owner collisions, and puts an advisory in the Actions job summary. Unknown/incomplete inspection is marked as such. This is deliberately **not merge-blocking**: source overlap does not prove a textual conflict. Agents still must inspect competing diffs, especially when the PR head or main changes after the preflight.
4. For parallel feature work use a short-lived `agent/<area>-<outcome>` branch and a **draft PR early** to signal ownership. In its description include scope, primary files, base SHA, what is done, what remains and blockers. Transition to ready when verified. For isolated tiny fixes, direct `main` commits remain permitted when Josh explicitly authorizes them in that session (never in autonomous runs), but re-read head and use an expected-SHA/fast-forward update; never force-push `main`.
5. Before final commit/merge, refresh `main` and the relevant open PRs. Rebase/merge new upstream changes as needed and rerun affected checks; do not overwrite another agent's files or delete branches by hand; closed-PR branches are removed automatically (see below). Prefer a single coherent PR to competing PRs for the same feature.
6. Test the affected behavior. GitHub Actions validates PRs targeting `main` and `clean-main` automatically (plus explicit manual dispatch); post-merge main pushes are validated by Cloudflare builds, not duplicate GitHub Actions runs. Cloudflare Workers Builds auto-builds/deploys eligible `main` pushes. Do **not** manually dispatch workflows or deploy without the user's explicit request.
7. Just before writing the final ChatGPT response, recheck **the SHA you actually submitted** and its relevant checks. Do not imply that passing checks on a previous SHA validates the current one. Different chats should agree on verifiable status, although their writing styles may differ.

## Autonomous and scheduled runs

A run nobody asked for in the moment (a scheduled task, an "independent maintainer" sweep, a recurring audit) follows stricter rules than a session Josh is steering:

1. **Work only from the backlog.** Pick one open GitHub issue labeled `agent-ready`, oldest first, that no open PR already references. If none exists, **stop and change nothing**. Don't invent polish work.
2. **One open autonomous PR at a time.** If a PR opened by a previous autonomous run is still open, update or finish that one, or stop. Never open a second.
3. **Always a PR, never a direct `main` push.** Link the issue (`Fixes #N`) and follow the scope of the issue only.
4. **Found something else?** Open a new issue describing the verified problem (evidence, steps, owner file) **without** the `agent-ready` label. Josh decides whether it is worth doing by adding the label.
5. **Taste changes need a human.** Visual redesigns, new features, retired-surface restorations and changes to `docs/CURRENT_PRODUCT_CONTRACT.md` behavior need an issue Josh wrote or labeled `agent-ready`, not an agent's own judgment.
6. A stale PR (no activity for 7 days, or no longer mergeable) is rebased or closed with a comment explaining what was kept.

Labels: `agent-ready` (approved for autonomous work), `needs-josh` (needs a product decision before anyone builds it).

Suggested scheduled-task prompt (daily or weekly, not hourly):

> Act as the LifeOS maintainer for joshmzamora/LifeOS. Read `AGENTS.md` and `docs/AGENT_COORDINATION.md`, then follow "Autonomous and scheduled runs" exactly. Pick at most one open `agent-ready` issue, implement it in a PR with the checks from `docs/VALIDATION_AND_RELEASE.md`, and report the PR, checks run and anything unverified. If there is no `agent-ready` issue, or an autonomous PR is already open, make no changes and say so.

## Standard ChatGPT completion report

Use these facts, with explicit unknowns; keep it compact and conversational rather than copying a stale report:

| Field | Required meaning |
| --- | --- |
| **Scope** | What user-visible change was made, or what was only proposed |
| **GitHub** | Actual branch and commit SHA or PR URL/number; state whether merged |
| **Verification** | Tests *executed*, outcomes, and any skipped tests or device checks |
| **CI** | `validate` status on the reviewed PR head SHA (main push CI intentionally absent): success, pending, failure, missing or unavailable |
| **Cloudflare** | `Workers Builds: lifeos` status on the merged production main SHA, separately from PR CI |
| **Live app** | "verified on device", "not verified", or "not published"; never infer device version from commit alone |
| **Next/blockers** | Known conflicts, failures and actionable remaining work |

Do not write "done", "deployed", "all branches merged", or "tests passed" when GitHub or executed commands do not support it. Do not claim to know another ChatGPT chat's uncommitted progress.

### Handoff when stopping mid-task

Update your open PR description/comment, not a frequently rewritten global progress file. Leave: user goal; current branch + SHA; exact files owned; what changed; tests/checks actually run; warnings and unfinished steps; next action. Never claim a PR or issue was updated unless the GitHub operation succeeded.

## Collision and release safeguards

- One canonical production line: `main`. `legacy/main` is read-only recovery; `clean-main` is retained staging history. Neither is a competing current product.
- **Branch hygiene:** `.github/workflows/branch-hygiene.yml` deletes a PR's head branch when the PR closes, if the branch still points at the PR's final head. Pushing to it after closing keeps it. Commits remain at `refs/pull/<n>/head`, so restore with `git fetch origin pull/<n>/head && git push origin FETCH_HEAD:refs/heads/<name>`. Agent sessions may lack permission to delete branches themselves; they don't need it.
- Overlap is determined by the affected source owner and behavior, **not just identical filenames**. Shared stylesheet changes can collide without changing the same line. The `agents:status -- --paths ...` command reads open PR file lists and labels exact collisions separately from source-owner review hints. An incomplete GitHub response is **unknown**, not "no conflicts"; inspect actual PR diffs before making a decision.
- Use PR diff and check timestamps for current facts. A green PR check does not imply a later `main` commit is green. The status command pins CI and Cloudflare checks to the captured `main` SHA, and detects if `main` moves while it reads; a stale warning means re-fetch.
- GitHub required status checks and protections are **optional repository settings**, not established by committing `AGENTS.md`. If available for this private repository, consider requiring the `validate` check on `main` and blocking force pushes. Do not assume an active ruleset unless verified through GitHub settings; never silently change protections.
- Source of user/profile data remains existing Worker/storage; no agent-coordination mechanism should introduce new app authentication, notification, sync or data behavior.
- Never publish private credentials, personal records, machine-local paths, or chat transcript contents in PRs/agent status reports.

## Quick start for a new ChatGPT conversation

Ask: "Continue LifeOS from GitHub. Read `AGENTS.md`, `docs/AI_HANDOFF.md`, and `docs/AGENT_COORDINATION.md`; check current `main`, open PRs, CI and Cloudflare status. Coordinate conflicting work before editing, then report the actual commit and verification status."

The repository can make agents work from the same evidence; it cannot automatically make independent ChatGPT conversations share their hidden context or read GitHub without a connected tool. The automated PR preflight uses only a read-only `GITHUB_TOKEN` and `pull_request` (never privileged `pull_request_target`), and cannot lock files or reserve ownership. Its findings are advisory and can become stale after new pushes.
