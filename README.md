# Pod

Pod is a shared campus app for three roommates. It brings workouts, tasks, dining menus and chores together on an iPhone Home Screen or in a desktop browser. The repository, Cloudflare Worker and stored data still use the name LifeOS.

[Try the demo or install Pod](https://lifeos.joshmzamora27.workers.dev/get) · [Run locally](#local-development) · [Check offline access](#pwa-behavior) · [See next steps](docs/NEXT_STEPS.md)

## Install Pod on iPhone

1. Open [Pod in Safari](https://lifeos.joshmzamora27.workers.dev/get). Pick a color and icon style.
2. Tap **Add to Home Screen** on the page. Wait for Pod’s instructions to appear. The page may reload to apply your icon.
3. In Safari, tap **Share → Add to Home Screen**. If the action is missing, look under **Edit Actions**. Turn on **Open as Web App** if offered, then tap **Add**.
4. Launch Pod from the new icon. If **Who are you?** appears, choose your profile or **Just looking around**. Before going offline, [check the saved app files](#pwa-behavior).

**Trying Pod first?** The demo uses sample data. Its edits stay in the preview. **Just look around** opens the actual app in your browser and remembers that choice. Return to [the install page](https://lifeos.joshmzamora27.workers.dev/get) whenever you want to add an icon.

**Android or desktop** — Open the same page and tap **Add to Home Screen** or **Install Pod**. Follow the browser prompt or choose **Android** or **Computer** in the instructions.

## Current product

Pod is used mostly as an installed iPhone PWA, with a desktop layout as well. Josh, Joel and Arav start with the same five customizable tabs:

- **Events** — what is worth going to on campus and around Dallas, with I'm in for the suite and a tap to add it to your own calendar.
- **Gym** — Choose a routine or an empty workout, edit weights and reps in the list, then check off each set. Focus mode shows one lift at a time. History, progress and Rec Center West hours are available from Gym.
- **Chores** — Simple checklist or Detailed shared suite rotation, shared added chores and each roommate's private chores.
- **Dining** — Dining Hall West menus and open status.
- **Tide** — an orca the three roommates look after together: chores feed it, workouts train it, and its home grows with every weekly goal they meet (`docs/ORCA.md`).

### Find a screen

- **Phone** — Tap your profile in the top right to find **To Do**, **Campus hours**, **Settings** and other screens missing from your tab bar. Scroll to the top if the button is hidden. Tap **Back** to return to the previous tab.
- **Desktop** — Open **Home** for a daily overview or use the sidebar to go directly to a screen.
- **Shared devices** — Check the active profile before editing. **Switch** reloads Pod with the selected profile. The optional [Face ID lock](docs/PROFILE_LOCK.md) protects that profile’s To Do list only.

See the [product contract](docs/CURRENT_PRODUCT_CONTRACT.md) for screen behavior and the [UI guide](docs/UI_ARCHITECTURE.md) to find the components behind each screen.

There is intentionally no My Calendar week view, More page, Today, Inbox, Coordinator, Notes, Plan Day, browser-assistant bridge, notification or workspace-backup UI in the current product. Do not route new work through those retired generations unless the product explicitly brings one back.

### Check Dining and campus hours

In **Dining**, tap **Today** and check the selected meal. The hall’s open status and the menu load separately. An empty menu alone can’t tell you whether the hall is closed.

| What you see | What to try |
| --- | --- |
| **No dishes match** | Tap **Show the full menu** to clear filters. |
| **No menu yet** or **The menu couldn’t load** | Tap **Try again** or follow **Dine On Campus** to check the source. |
| **Showing saved dishes** | Pod kept a menu for the selected date after a refresh failed. Check again before making a trip. |

In **Campus hours**, **Change day** changes the dining schedule. Gym and library cards still show today’s hours. Check [UREC](https://urec.utdallas.edu/) for another day’s recreation schedule.

## What follows you to another device?

| What you open | Where to find the same data |
| --- | --- |
| To Do task lists | Select the same resident profile. Each resident has a separate list. A locked list needs an unlock to sync. |
| To Do → Document, Gym, calendar and **Just you** chores | Use the same profile and linked workspace. Matching task lists alone don’t confirm a link. |
| Shared chores, suite XP and Tide | The three resident profiles share these. A visitor doesn’t join the suite. |
| Dining favorites | Saved on this device for the selected profile. |
| Gym position within an exercise | Each device remembers its own place in the workout. |

**Link a second device.** On the device with the data you want, open **Settings → Use Pod on another device → Create a code**. Select the same profile on the second device, enter the code under **Use Pod on another device** and tap **Link**. The code works once and expires in 30 minutes. Keep codes and pairing links private. A link can also unlock the profile’s protected list.

**If Pod warns about unsent changes**, choose **Not now** when linking or **Stay linked** when unlinking. Reconnect and let edits finish syncing first. Unlinking returns the joining device to its previous workspace. Changes still waiting belong to the workspace where you made them.

## Architecture

```text
apps/web/           Next.js App Router PWA + Cloudflare Worker entry point
packages/core/      Domain models and persistence contracts
packages/commands/  Typed command and life-change proposal contracts
packages/scheduler/ Deterministic scheduling logic
```

The Cloudflare Worker and SQLite Durable Objects are authoritative. Browser caches are convenience/offline layers, not sources of truth.

Tasks describe intent, deadline, priority, estimate, completion, and To Do list metadata. Concrete task placement lives in WorkSessions. Proposal-based mutations preserve deterministic validation and exact before/after state where that flow is used.

### To Do

To Do opens on task lists. The **Document** button opens a separate editor in the active workspace.

- `apps/web/src/components/simple-todo-view.tsx` — UI and interaction state.
- `apps/web/src/lib/todos/simple-todo-model.ts` — list classification, ordering, and due-state rules.
- `apps/web/src/lib/todos/simple-todo-persistence.ts` — tab/custom-class state and old simple-To-Do migration reads.
- `apps/web/src/lib/todos/todo-local-store.ts` — offline queue, snapshot cache, and import markers.
- `apps/web/src/lib/todos/use-simple-todo-task-creation.ts` — task creation and old simple-To-Do migration.
- `apps/web/src/lib/hooks/use-shared-todos.ts` — resident task list synchronization, device-workspace recovery and live updates.
- `apps/web/src/lib/storage/shared-todos.ts` — validated operation format and deterministic projection.
- `apps/web/src/worker/lifeos-user-with-shared-todos.ts` — authoritative persistence, tombstones, WebSocket fan-out, and recovery from older device workspaces.

For migration and queue rules, see [workspace and profile scope](docs/STATE_COMPATIBILITY.md#workspace-and-profile-scope). The [To Do lock guide](docs/PROFILE_LOCK.md) explains how cached copies behave after sign-out.

## Local development

Requirements: Node.js 22 and npm.

```bash
npm ci
npm run dev
```

`npm run dev` builds the OpenNext Worker bundle and runs Wrangler with local Durable Object storage.

For UI-only work with Next.js fast refresh:

```bash
npm run dev:ui
```

Cloudflare-bound API routes are intentionally unavailable in UI-only mode.

Before merging or handing off a change:

```bash
npm run docs:check
npm run lint
npm run typecheck
npm test
npm run build:worker
```

**`main` is the canonical LifeOS branch.** GitHub Actions is not used. Run the applicable local checks in `docs/VALIDATION_AND_RELEASE.md` before merging; Cloudflare Workers Builds independently builds and deploys `main`. The clean-history cutover completed on 2026-10-16 at commit `a5e41b7`. The pre-cutover production tree is preserved read-only as the `legacy-main-2026-10-15` tag. The documentation index has a separate `npm run docs:check` consistency check and `npm run docs:test` for its generator; stage new files before refreshing with `npm run docs:index`.

## PWA behavior

Before leaving Wi-Fi, open **Settings → Advanced → Offline access → Check now** on the device you plan to use.

| What Pod reports | What to do |
| --- | --- |
| Ready to open offline | The app files are saved. Fresh menus and cross-device sync still need a connection. |
| Update saved | Finish your work, then reopen Pod to use the new version. Checking leaves the current screen and drafts in place. |
| Update pending, offline copy available | Keep using the saved version and check again when connected. |
| Offline access unavailable or incomplete | Reopen Pod online and run the check again before relying on offline access. |

This check covers app files. After reconnecting, check tasks under the same resident profile. For Gym, the other device must also be linked to the same workspace. See [runtime and recovery](docs/RUNTIME_DATA_FLOW.md) for how Pod handles pending edits.

### Missing a workout on another device?

1. Check the profile on both devices and whether they’re linked under **Settings → Use Pod on another device**. If Pod warns that changes may still be unsent, cancel the link change and keep the original device intact.
2. If the original device still shows the workout, open **Gym → History → Backup and recovery → Export backup** there. Keep the file private.
3. To transfer the workout, open that same profile on the destination device. Go to **Backup and recovery**, choose **Import backup** and review the confirmation. Import is available when there’s no active workout on that device. It merges the backup with existing workouts.
4. Check the workout date, exercises and sets in History. Keep the export until you’ve confirmed the result.

If the workout is still missing, follow the [Gym troubleshooting guide](docs/AI_DEBUGGING_RUNBOOK.md#missing-gym-data) before clearing anything.

## Deployment

Cloudflare Workers Builds publishes runtime changes from `main`. Documentation paths may be excluded by build settings. For an app release, check **Workers Builds: lifeos** on the exact merge commit and verify the live assets. An already-open PWA may still be using an older copy. Follow the [release guide](docs/VALIDATION_AND_RELEASE.md) for verification.

Cloudflare production Build settings should target `joshmzamora/LifeOS` → `main`, with build command `npm run build:worker` and deploy command `npm run deploy --workspace @lifeos/web` from the repository root. The default `wrangler deploy` command should not replace the OpenNext deploy command.

To exercise the production Worker bundle locally:

```bash
npm run preview --workspace @lifeos/web
```

For an explicitly requested manual Cloudflare deployment (e.g., to recover from a Git integration issue):

```bash
npx wrangler login
npm run deploy --workspace @lifeos/web
```

Node.js 22 is pinned in `.node-version`.

### Build-minute budget

Only merge completed, validated work; each production `main` update triggers a new Cloudflare Workers build. Batch related agent changes into coherent releases rather than repeatedly merging cosmetic micro-commits. Keep normal changes in PRs and run the applicable local validation commands before merging.

In Cloudflare Workers > `lifeos` > Settings > Build, set Branch control to production branch `main`, turn off **Enable Preview Builds** if previews are unnecessary, and use Build watch paths (includes `*`) to exclude documentation-only files such as `docs/*`, `.github/*`, `README.md`, `AGENTS.md`, `CLAUDE.md`, and `GEMINI.md`. Dashboard settings are external to this repository and need to be verified separately; code changes alone do not toggle them. Do not filter out runtime source, package manifests, locks, scripts, or Worker configuration. Keep Cloudflare build caching enabled if available.

## Development rules

- Prefer the canonical implementation over compatibility shims or another CSS override layer.
- `apps/web/src/app/lifeos.css` is the only stylesheet (see `docs/DESIGN_SYSTEM.md`)
- Delete superseded UI generations instead of keeping multiple ways to do the same job.
- Keep browser storage access out of React render paths; client components can still be server-rendered.
- Keep scheduling deterministic and provider-independent.
- Keep imports/recovery paths explicit and backward-compatible where persisted user data depends on them.
- Add regression tests for real contracts and root causes, not source-string snapshots of old implementations.

## AI agents

Start every session with `AGENTS.md` (Claude reads it through `CLAUDE.md`, Gemini through `GEMINI.md`, Copilot through `.github/copilot-instructions.md`), then `docs/AI_HANDOFF.md` and `docs/AGENT_COORDINATION.md`. Re-fetch the live `main` SHA, open PRs and check runs; separate chats never share state. `npm run agents:status -- --paths <file>` reports overlaps with open PRs (read-only; needs `GH_TOKEN` for the private repo). Report the exact commit, local validation result, Cloudflare build result, and whether the installed PWA was actually verified.

Branches are short-lived. Delete merged PR branches using GitHub's native branch deletion option or manually after checking that the branch has not moved and is not used by an open PR. An existing branch with no open PR is not active work.

## Roadmap

[Next steps](docs/NEXT_STEPS.md) tracks open decisions, device checks and completion criteria. [The handoff](docs/AI_HANDOFF.md) records recent work and the limits of the available test evidence.

## License

[MIT](LICENSE)
