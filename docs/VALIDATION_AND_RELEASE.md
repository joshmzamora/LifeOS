# Verification and manual release guide

No automatic deployment, no Vercel integration, and no automatic CI jobs. The user authorizes deployment separately from a code change. A commit/PR merge does not mean the live PWA has changed.

## Which checks matter?

| Change | Minimum local checks | Additional checks |
| --- | --- | --- |
| Docs and agent instructions | `npm run docs:check`; `npm run docs:test` when editing index tooling | Validate all new paths/anchors and code references |
| UI markup and styling | Targeted Vitest + lint/typecheck | 320/375/390/430px, landscape, desktop; light/dark, keyboard, safe areas, long/empty/error data |
| Cache or PWA service worker | Focused cache/worker tests + worker build | Offline/online transition, reload, stale code after update, installed iOS |
| Storage / migrations / commands | Affected tests, typecheck, Worker build | Old snapshots, retries, idempotency, profile switch, duplicate/conflicting updates |
| Scheduling and timezone | Scheduler/date tests with explicit timezone | DST, overnight, recurrence, task/work-session boundaries |

## Available commands (run only when needed)

From repository root, with Node.js 22:

```sh
npm run docs:check
npm run docs:test
npm run lint
npm run typecheck
npm test
npm run build:worker
```

`npm run dev:ui` uses Next dev without full Cloudflare API behavior. `npm run dev` builds the Worker and uses Wrangler's local state. Do not confuse UI-only render success with Cloudflare persistence correctness.

## Code review checklist

- Are file ownership and changes inside the agreed scope? Did the PR update relevant docs and `docs/FILE_INDEX.md`?
- Did we avoid regressions to retired UI generations, notifications, automatic CI, and manual deploy policy?
- Did new selectors land in the sole `apps/web/src/app/lifeos.css` rather than another stylesheet?
- Are live vs cached states correctly labeled? Does any source failure erase useful saved content?
- Are offline edits, per-profile data, legacy markers/tombstones, and validation preserved?
- Are keyboard and screen-reader semantics intact? Are iPhone input text and tap targets comfortable?
- Does the PR distinguish static/source review from tests **actually executed**, and record unresolved device/production checks?

## Manual deployment (only when explicitly requested)

The repo's `README.md` has current Wrangler/OpenNext commands. The coding agent should not run them during ordinary editing. If user authorizes a release: verify target revision, run appropriate checks, deploy to the user-specified environment, confirm actual PWA serving revision, and verify offline/cache changes on the real device. If access is unavailable, report that deployment is unverified rather than claiming success.

## Stale-client checklist

When merged code is not visible: compare main SHA vs deployed build → inspect Safari standalone vs browser context → inspect service-worker cache/update state → confirm old tabs/clients have reloaded → finally debug UI. Do not bump versions blindly or delete offline/user data to force a new first paint.

## Completion report

Provide commit/PR, file paths, user-visible behavior, actual commands/outcomes (and unrun checks), preservation of data, manual deployment status, and any remaining follow-up. A source-string assertion alone does not establish runtime correctness.
