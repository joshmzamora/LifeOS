# Complete LifeOS file index

Generated inventory of repository files. Descriptions are maintained by humans and preserved by `npm run docs:index`. Use this for navigation, not as a replacement for reading source and scoped `AGENTS.md`.

**Coverage:** 805 files in 44 sections (including this index).

## Repository root

- `.editorconfig` — editorconfig project file.
- `.gitignore` — gitignore project file.
- `.node-version` — node version project file.
- `AGENTS.md` — Primary repository rules and AI coding-agent workflow.
- `CLAUDE.md` — Claude agent entrypoint importing root project instructions.
- `GEMINI.md` — Gemini agent entrypoint to shared project instructions.
- `LICENSE` — LICENSE project file.
- `README.md` — Project architecture, local commands, and manual deployment instructions.
- `package-lock.json` — package lock configuration or tooling metadata.
- `package.json` — package configuration or tooling metadata.
- `tsconfig.base.json` — tsconfig base configuration or tooling metadata.

## GitHub automation and agent config

- `.github/AGENTS.md` — Scoped coding-agent instructions for .github.
- `.github/PULL_REQUEST_TEMPLATE.md` — PR checklist for compatibility, docs maintenance, real test evidence and user-controlled deployment.
- `.github/copilot-instructions.md` — GitHub Copilot repository-wide agent instructions.
- `.github/instructions/state.instructions.md` — GitHub Copilot path-specific Worker/storage/shared package safety instructions.
- `.github/instructions/ui.instructions.md` — GitHub Copilot path-specific UI instructions.

## apps/web and tooling

- `apps/web/.env.example` — env example project file.
- `apps/web/AGENTS.md` — Scoped coding-agent instructions for apps/web.
- `apps/web/CLAUDE.md` — CLAUDE project file.
- `apps/web/cloudflare-env.d.ts` — cloudflare env d project file.
- `apps/web/custom-worker.ts` — Cloudflare Worker entrypoint for live To Do, public calendar feeds, and OpenNext.
- `apps/web/e2e/app-feel.e2e.ts` — iPhone WebKit app-feel checks: long-press selection, re-tap tab to top, More push/pop motion, launch images load.
- `apps/web/e2e/chore-stickers.e2e.ts` — A sticker from Pod to another phone's browser: name, lost answer, retry, undo, print and turn off.
- `apps/web/e2e/desktop.e2e.ts` — Desktop Playwright checks: wheel scrolling with fixed sidebar, Settings section links, and right-click/More menus.
- `apps/web/e2e/device-link.e2e.ts` — Exercises pairing, To Do document and preference sync across devices, and restoration of the original workspace.
- `apps/web/e2e/dining.e2e.ts` — iPhone e2e: Dining menu shows with the status feed down and keeps same-day dishes when a refresh fails.
- `apps/web/e2e/events.e2e.ts` — Events on iPhone: order, filters, I'm in between roommates, failures.
- `apps/web/e2e/fixtures.ts` — Playwright fixtures: stubs third-party campus feeds, unique titles, dock navigation and To Do sync helpers.
- `apps/web/e2e/front-door.e2e.ts` — The website on iPhone: icon, demo, looking around, first launch.
- `apps/web/e2e/gym-recovery.e2e.ts` — iPhone e2e: a lost reply, lost browser storage, two phones and a newly linked phone keep every Gym set.
- `apps/web/e2e/gym.e2e.ts` — iPhone e2e: start a routine, log a set, finish with confirmation, find it in History after reload.
- `apps/web/e2e/home.e2e.ts` — Desktop browser tests: Home cards, customizing, number keys and Ctrl+K.
- `apps/web/e2e/lab.e2e.ts` — The iPhone test page loads, remembers answers and never calls Pod’s API.
- `apps/web/e2e/launch.e2e.ts` — The installed app's opening, frame by frame: launch image match, no returning word, no jumps, reloads, late screens, photos.
- `apps/web/e2e/moments.e2e.ts` — iPhone e2e: finished tasks leave without gaps, and a segmented highlight ends on the last choice.
- `apps/web/e2e/offline-changes.e2e.ts` — iPhone e2e: a rejected offline change shows the bar; Retry saves it and Discard drops it.
- `apps/web/e2e/offline-releases.e2e.ts` — Browser tests of the real app and service worker across releases: open pages, interrupted updates, rollback and full storage.
- `apps/web/e2e/orca.e2e.ts` — iPhone e2e for Tide: one screen without scrolling, play, claiming once, the shared name, reduced motion, and the strip.
- `apps/web/e2e/performance.perf.ts` — Opt-in iPhone WebKit profiling (`npm run test:perf`): personal-state hydration request counts, launch/navigation timings, bounded virtualized To Do and Gym History at 1k–5k rows. Not run in CI.
- `apps/web/e2e/phone-layout.e2e.ts` — Measures every phone screen: shared left edge and title line, nothing cut off or wider than the screen.
- `apps/web/e2e/pod-stats.e2e.ts` — iPhone e2e for Pod stats: the one-time note, visits, the page, turning off, deleting, and no typed text sent.
- `apps/web/e2e/private-chores.e2e.ts` — Private repeating chores keep exactly one next round through closes, lost replies, offline checks and two devices.
- `apps/web/e2e/profile-lock.e2e.ts` — Chromium with a virtual authenticator: starting, stopping, unlocking, linking and offline use of a locked list.
- `apps/web/e2e/screen-load-error.e2e.ts` — iPhone e2e: a screen whose file is missing shows the message; Reload opens it and Open Events leaves it.
- `apps/web/e2e/screens.e2e.ts` — iPhone e2e: a full screen slides over its tab, and swiping back returns through the tabs.
- `apps/web/e2e/sheets.e2e.ts` — iPhone e2e: sheets slide away when closed, follow a finger, and keep a form with typed text.
- `apps/web/e2e/simple.e2e.ts` — iPhone e2e: Simple Gym and Chores defaults, shared chore sync, tab bar editing, and Settings customization.
- `apps/web/e2e/start-worker.mjs` — Builds (unless E2E_SKIP_BUILD=1) and starts the local Wrangler Worker with empty e2e state for Playwright.
- `apps/web/e2e/tide-room.e2e.ts` — Tide in your room: only with AR, the right link and file, and Extras at every size.
- `apps/web/e2e/tide-tilt.e2e.ts` — Tilting water with a simulated iPhone sensor: permission, listening and direction.
- `apps/web/e2e/tide-voice.e2e.ts` — Tide's sounds: off by default, only on its screen, and back after the background.
- `apps/web/e2e/todo-document.e2e.ts` — iPhone editing, persistence, offline merge, and workspace isolation checks.
- `apps/web/e2e/todo.e2e.ts` — iPhone e2e: inline task add/complete/persist, offline queue sync to a second device, per-list drafts.
- `apps/web/e2e/touch-click.e2e.ts` — iPhone's own click on chores, tasks and sets: once per tap, one accessible button, and the setting that turns it off.
- `apps/web/e2e/touch-targets.e2e.ts` — iPhone WebKit 44x44px hit-area audit (hit-tested, not CSS strings) across the main phone screens, editors and an active workout.
- `apps/web/eslint.config.mjs` — eslint config project file.
- `apps/web/next-env.d.ts` — next env d project file.
- `apps/web/next.config.ts` — next config project file.
- `apps/web/open-next.config.ts` — open next config project file.
- `apps/web/package.json` — package configuration or tooling metadata.
- `apps/web/playwright.config.ts` — Playwright config: iPhone 15 WebKit project against the local Worker started by e2e/start-worker.mjs.
- `apps/web/playwright.perf.config.ts` — Playwright config for the opt-in `e2e/*.perf.ts` profiling specs; reuses the e2e Worker setup.
- `apps/web/scripts/generate-brand-images.mjs` — Writes the app icons and iOS launch images from the mark and the running opening.
- `apps/web/scripts/offline-assets.mjs` — Builds the list of versioned scripts and styles for offline updates.
- `apps/web/scripts/render-tide-sounds.mjs` — Renders Tide's sounds to WAV files and prints loudness and spectrum.
- `apps/web/tsconfig.json` — tsconfig configuration or tooling metadata.
- `apps/web/vitest.config.mts` — vitest config mts project file.
- `apps/web/wrangler.jsonc` — Cloudflare Worker assets, Durable Object bindings, exports, and observability.

## apps/web/public

- `apps/web/public/_headers` — Security and cache headers for static files; pages and API answers get theirs from next.config.ts.
- `apps/web/public/apple-touch-icon.png` — Static PWA asset (png); review cache/manifest references.
- `apps/web/public/icon-192.png` — Static PWA asset (png); review cache/manifest references.
- `apps/web/public/icon-512.png` — Static PWA asset (png); review cache/manifest references.
- `apps/web/public/icon-maskable-512.png` — Static PWA asset (png); review cache/manifest references.
- `apps/web/public/icon.svg` — Static PWA asset (svg); review cache/manifest references.
- `apps/web/public/icons/arcade-ring-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/arcade-ring-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/arcade-ring-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/arcade-ring-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/arcade-rings-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/arcade-rings-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/arcade-rings-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/arcade-rings-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/arcade-word-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/arcade-word-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/arcade-word-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/arcade-word-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/bubblegum-ring-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/bubblegum-ring-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/bubblegum-ring-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/bubblegum-ring-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/bubblegum-rings-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/bubblegum-rings-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/bubblegum-rings-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/bubblegum-rings-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/bubblegum-word-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/bubblegum-word-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/bubblegum-word-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/bubblegum-word-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/pod-ring-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/pod-ring-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/pod-ring-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/pod-ring-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/pod-rings-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/pod-rings-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/pod-rings-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/pod-rings-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/pod-word-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/pod-word-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/pod-word-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/pod-word-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/quiet-ring-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/quiet-ring-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/quiet-ring-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/quiet-ring-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/quiet-rings-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/quiet-rings-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/quiet-rings-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/quiet-rings-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/quiet-word-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/quiet-word-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/quiet-word-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/quiet-word-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/sunday-ring-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/sunday-ring-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/sunday-ring-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/sunday-ring-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/sunday-rings-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/sunday-rings-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/sunday-rings-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/sunday-rings-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/sunday-word-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/sunday-word-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/sunday-word-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/sunday-word-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/varsity-ring-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/varsity-ring-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/varsity-ring-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/varsity-ring-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/varsity-rings-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/varsity-rings-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/varsity-rings-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/varsity-rings-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/varsity-word-180.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/varsity-word-192.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/varsity-word-512.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/icons/varsity-word-maskable.png` — Home Screen icon; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/lab/index.html` — Temporary page of iPhone web app checks, opened from Settings → Advanced; stands alone.
- `apps/web/public/launch/arcade-375x667-2x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/arcade-375x812-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/arcade-390x844-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/arcade-393x852-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/arcade-402x874-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/arcade-414x896-2x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/arcade-414x896-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/arcade-420x912-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/arcade-428x926-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/arcade-430x932-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/arcade-440x956-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/bubblegum-375x667-2x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/bubblegum-375x812-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/bubblegum-390x844-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/bubblegum-393x852-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/bubblegum-402x874-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/bubblegum-414x896-2x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/bubblegum-414x896-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/bubblegum-420x912-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/bubblegum-428x926-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/bubblegum-430x932-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/bubblegum-440x956-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/pod-375x667-2x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/pod-375x812-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/pod-390x844-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/pod-393x852-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/pod-402x874-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/pod-414x896-2x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/pod-414x896-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/pod-420x912-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/pod-428x926-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/pod-430x932-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/pod-440x956-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/quiet-375x667-2x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/quiet-375x812-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/quiet-390x844-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/quiet-393x852-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/quiet-402x874-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/quiet-414x896-2x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/quiet-414x896-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/quiet-420x912-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/quiet-428x926-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/quiet-430x932-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/quiet-440x956-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/sunday-375x667-2x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/sunday-375x812-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/sunday-390x844-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/sunday-393x852-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/sunday-402x874-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/sunday-414x896-2x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/sunday-414x896-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/sunday-420x912-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/sunday-428x926-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/sunday-430x932-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/sunday-440x956-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/varsity-375x667-2x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/varsity-375x812-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/varsity-390x844-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/varsity-393x852-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/varsity-402x874-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/varsity-414x896-2x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/varsity-414x896-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/varsity-420x912-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/varsity-428x926-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/varsity-430x932-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/launch/varsity-440x956-3x.png` — iOS launch image for one iPhone size and icon color; generated by `scripts/generate-brand-images.mjs`.
- `apps/web/public/sw.js` — App shell/static cache, offline fallback, and no push delivery.
- `apps/web/public/tide-room-adult-v1.usdz` — Tide swimming at its adult size, for Apple’s AR viewer; made by `scripts/tide-usdz.py`.
- `apps/web/public/tide-room-calf-v1.usdz` — Tide swimming at its calf size, for Apple’s AR viewer; made by `scripts/tide-usdz.py`.
- `apps/web/public/tide-room-juvenile-v1.usdz` — Tide swimming at its juvenile size, for Apple’s AR viewer; made by `scripts/tide-usdz.py`.
- `apps/web/public/tide-room-leader-v1.usdz` — Tide swimming at its leader size, for Apple’s AR viewer; made by `scripts/tide-usdz.py`.
- `apps/web/public/tide-room-young-v1.usdz` — Tide swimming at its young size, for Apple’s AR viewer; made by `scripts/tide-usdz.py`.
- `apps/web/public/tide-v1.glb` — CC0 orca mesh and textures from Grab3D, loaded by orca-model.ts.

## apps/web/src/app

- `apps/web/src/app/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/app.
- `apps/web/src/app/apple-startup-images.ts` — Generated list of iOS launch images and their device media queries, used by `layout.tsx` metadata.
- `apps/web/src/app/error.tsx` — Message, Reload and Open Events shown when a screen can’t load or crashes.
- `apps/web/src/app/get/[look]/app.webmanifest/route.ts` — The manifest of one icon.
- `apps/web/src/app/get/[look]/page.tsx` — The website for one icon, whose head carries it.
- `apps/web/src/app/get/demo/page.tsx` — The page in the website’s frame: the app with nothing real behind it.
- `apps/web/src/app/get/page.tsx` — The website with the default icon.
- `apps/web/src/app/layout.tsx` — Root metadata, early theme/PWA mode, and canonical CSS import.
- `apps/web/src/app/lifeos.css` — Root stylesheet entrypoint; imports ordered application style layers.
- `apps/web/src/app/manifest.webmanifest/route.ts` — The app's own manifest.
- `apps/web/src/app/page.tsx` — Application mount, bootstrap, gestures, and service worker registration.
- `apps/web/src/app/starting-profile.test.tsx` — Who a browser is at first paint and on later visits, for every kind of saved data, cookie, install and link.

## apps/web/src/app/api

- `apps/web/src/app/api/calendar-feed/route.ts` — API route for calendar feed; inspect forwarding/scope.
- `apps/web/src/app/api/change-sets/[id]/undo/route.ts` — API route for change sets/[id]/undo; inspect forwarding/scope.
- `apps/web/src/app/api/commands/proposals/route.ts` — API route for commands/proposals; inspect forwarding/scope.
- `apps/web/src/app/api/data/route.ts` — API route for data; inspect forwarding/scope.
- `apps/web/src/app/api/events/dallas/route.ts` — Fetches the Dallas sources, each with its own time limit.
- `apps/web/src/app/api/events/ics/route.ts` — One event as a calendar file; stores nothing.
- `apps/web/src/app/api/integrations/utd/campus-status/route.ts` — API route for integrations/utd/campus status; inspect forwarding/scope.
- `apps/web/src/app/api/integrations/utd/dining/menu/route.test.ts` — Regression tests for UTD Dining menu route validation and date-keyed caching.
- `apps/web/src/app/api/integrations/utd/dining/menu/route.ts` — Server route for venue/date-specific UTD Dining menu data.
- `apps/web/src/app/api/integrations/utd/dining/route.test.ts` — Regression tests for UTD Dining status route and open/closed fallback handling.
- `apps/web/src/app/api/integrations/utd/dining/route.ts` — Server route for UTD Dining live/status data independent of menus.
- `apps/web/src/app/api/integrations/utd/events/route.test.ts` — Regression tests for UTD events route filtering, merging and error fallback.
- `apps/web/src/app/api/integrations/utd/events/route.ts` — API route for integrations/utd/events; inspect forwarding/scope.
- `apps/web/src/app/api/personal-state/[namespace]/route.ts` — API route for personal state/[namespace]; inspect forwarding/scope.
- `apps/web/src/app/api/pod-stats/route.ts` — Validates the suite profile and forwards Pod stats to the shared-suite Durable Object.
- `apps/web/src/app/api/proposals/[id]/apply/route.ts` — API route for proposals/[id]/apply; inspect forwarding/scope.
- `apps/web/src/app/api/shared-suite/route.ts` — Validates suite profile routing and forwards GET/POST to the shared-suite Durable Object.
- `apps/web/src/app/api/shared-todos/route.ts` — Scoped API forwarding for shared To Do GET/POST requests.
- `apps/web/src/app/api/todo-document/route.ts` — Forward document requests to the active private workspace.
- `apps/web/src/app/api/upcoming/events/route.ts` — API route for upcoming/events; inspect forwarding/scope.

## apps/web/src/components

- `apps/web/src/components/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/components.
- `apps/web/src/components/add-item-sheet-defaults.test.ts` — Regression tests for add item sheet defaults.
- `apps/web/src/components/add-item-sheet-drafts.test.tsx` — Checks that a new item keeps its typed-text protection when switching between Task and Event.
- `apps/web/src/components/add-item-sheet.test.tsx` — Regression tests for add item sheet.
- `apps/web/src/components/add-item-sheet.tsx` — UI module: add item sheet; style in app/lifeos.css.
- `apps/web/src/components/appearance-controller.tsx` — UI module: appearance controller; style in app/lifeos.css.
- `apps/web/src/components/appearance-preference.tsx` — UI module: appearance preference; style in app/lifeos.css.
- `apps/web/src/components/appearance-quick-toggle.tsx` — UI module: appearance quick toggle; style in app/lifeos.css.
- `apps/web/src/components/calendar-feed-settings.test.tsx` — Component tests for calendar feed URL creation, copy, regeneration and disable flows.
- `apps/web/src/components/calendar-feed-settings.tsx` — UI module: calendar feed settings; style in app/lifeos.css.
- `apps/web/src/components/calendar-instant-load-contract.test.ts` — Regression tests for calendar instant load contract.
- `apps/web/src/components/chore-board.test.tsx` — ChoreBoard component regression tests for post-create filter visibility; owned by web UI.
- `apps/web/src/components/chore-board.tsx` — Private custom chore board used in Detailed Chores layout; style in app/lifeos.css.
- `apps/web/src/components/chore-sections.tsx` — UI module: chore sections; style in app/lifeos.css.
- `apps/web/src/components/chore-stickers.test.tsx` — The stickers sheet: the right code, what can be printed, print or share, and asking before Turn off.
- `apps/web/src/components/chore-stickers.tsx` — Stickers sheet in Chores: list, one sticker with code and NFC steps, print page, Turn off, and the Stickers link.
- `apps/web/src/components/comet-links.tsx` — UT Dallas shortcuts shared by Profiles, the desktop sidebar and keyboard search.
- `apps/web/src/components/command-palette.tsx` — Ctrl+K palette and number-key navigation.
- `apps/web/src/components/confirm-action-sheet.test.tsx` — Interaction regression tests for destructive confirmation keyboard isolation.
- `apps/web/src/components/confirm-action-sheet.tsx` — UI module: confirm action sheet; style in app/lifeos.css.
- `apps/web/src/components/css-contract.test.ts` — Enforces the single stylesheet: tokens only, no `!important`, one breakpoint, no dead classes.
- `apps/web/src/components/device-link-settings.tsx` — Creates and accepts device invitations in Settings and restores the original workspace.
- `apps/web/src/components/embedded-gym-surface.test.tsx` — Gym logger loading, queued actions, retries and cancellation.
- `apps/web/src/components/embedded-gym-surface.tsx` — UI module: embedded gym surface; style in app/lifeos.css.
- `apps/web/src/components/events-view.tsx` — Events tab: the lead poster, tonight, the weekend rail, days, plans and an event's sheet.
- `apps/web/src/components/front-door-demo.test.ts` — Every screen has something to try, and the hints move on.
- `apps/web/src/components/front-door-demo.tsx` — The demo’s frame on the website, and the words that go with it.
- `apps/web/src/components/front-door.tsx` — The website: the words, the demo’s stage, what is inside, and adding Pod.
- `apps/web/src/components/guest-chores.tsx` — Chores for someone only looking around: no names, no list.
- `apps/web/src/components/gym-app-polish-contract.test.ts` — Regression tests for gym app polish contract.
- `apps/web/src/components/gym-dashboard-views.tsx` — UI module: gym dashboard views; style in app/lifeos.css.
- `apps/web/src/components/gym-focus.test.tsx` — Tests logging in the one-at-a-time workout: double taps, held buttons, carried weights, added sets.
- `apps/web/src/components/gym-focus.tsx` — Optional Focus mode shows one exercise at a time, advice, dials, set chips, one Log button, the record moment.
- `apps/web/src/components/gym-form-guide.tsx` — On-demand strength illustrations in the Gym preview and workout sheets.
- `apps/web/src/components/gym-history-number-editing.test.tsx` — Interaction tests for editing Gym History numeric fields with mobile keyboards.
- `apps/web/src/components/gym-history-view.tsx` — UI module: gym history view; style in app/lifeos.css.
- `apps/web/src/components/gym-home-view.tsx` — UI module: gym home view; style in app/lifeos.css.
- `apps/web/src/components/gym-illustrations.tsx` — Shared Gym muscle maps and exercise sketches for workout previews and exercise settings.
- `apps/web/src/components/gym-location-auto-find-disabled.test.ts` — Regression tests for gym location auto find disabled.
- `apps/web/src/components/gym-overlays.tsx` — UI module: gym overlays; style in app/lifeos.css.
- `apps/web/src/components/gym-plate-calculator.test.tsx` — Interaction tests for fractional plate weights and mobile keyboard editing in Gym.
- `apps/web/src/components/gym-progress-view.tsx` — UI module: gym progress view; style in app/lifeos.css.
- `apps/web/src/components/gym-recap.tsx` — Finish screen after a workout: totals, what went up, XP for Tide, Undo finish.
- `apps/web/src/components/gym-routine-target-editing.test.tsx` — Interaction tests for editing Gym routine sets and rep targets on mobile.
- `apps/web/src/components/gym-routines-view.tsx` — UI module: gym routines view; style in app/lifeos.css.
- `apps/web/src/components/gym-set-list.tsx` — Simple Gym workout list, inline set edits, rest clock and exercise sheets.
- `apps/web/src/components/gym-setup.tsx` — Simple Gym plan setup, weight units and next workout preview.
- `apps/web/src/components/gym-split-picker.tsx` — Shared workout split selector on Gym and Workout log Home.
- `apps/web/src/components/gym-surface-behavior.test.tsx` — Interaction tests for Gym surface: stepper holds, clock, undo, recovery and preferences.
- `apps/web/src/components/gym-surface-xp.test.tsx` — Regression tests for Gym suite XP posting, reversals, restores and Simple-mode toast hiding.
- `apps/web/src/components/gym-surface.tsx` — UI module: gym surface; style in app/lifeos.css.
- `apps/web/src/components/gym-workout-sheets.tsx` — Sheets over the workout: the whole workout in any order (or What’s next?), and everything else to change about an exercise or set.
- `apps/web/src/components/hold-menu.tsx` — Shared 450ms press-and-hold, right-click and desktop More action sheet (`useHold`, `useHoldMenu`, `HoldMenuSheet`).
- `apps/web/src/components/home-cards.tsx` — What each Home card shows, read from the same sources as its full screen.
- `apps/web/src/components/home-view.tsx` — Home dashboard: card order, width, drag and Customize.
- `apps/web/src/components/item-details-form.tsx` — UI module: item details form; style in app/lifeos.css.
- `apps/web/src/components/item-proposal-review.tsx` — UI module: item proposal review; style in app/lifeos.css.
- `apps/web/src/components/lifeos-app-task-detail.test.tsx` — Regression tests for lifeos app task detail.
- `apps/web/src/components/lifeos-app.tsx` — Global shell: SharedSuiteProvider, orca bar, More-screen routing and Back, editor sheets, screen composition.
- `apps/web/src/components/lifeos-haptics.tsx` — Delegated touch-feedback controller for lazy views and portals.
- `apps/web/src/components/lifeos-navigation-shell.tsx` — Desktop sidebar and mobile dock; both render `navigation.tsx`.
- `apps/web/src/components/lifeos-style-classes.ts` — UI module: lifeos style classes; style in app/lifeos.css.
- `apps/web/src/components/lifeos-workspace-views.tsx` — Retained React Activity screens and on-demand imports.
- `apps/web/src/components/mobile-gym-accessibility-contract.test.ts` — Regression tests for mobile gym accessibility contract.
- `apps/web/src/components/mobile-profiles-accessibility.test.ts` — Regression tests for mobile profiles accessibility.
- `apps/web/src/components/mobile-profiles-surface.test.tsx` — Accessibility and link tests for the Profiles sheet, More screens and appearance controls.
- `apps/web/src/components/mobile-profiles-surface.tsx` — Profiles sheet: switch profile, More links (Tide, Campus hours, Settings), UT Dallas links, Appearance.
- `apps/web/src/components/mobile-pwa-launch-screen.test.tsx` — Regression tests for mobile pwa launch screen.
- `apps/web/src/components/mobile-pwa-launch-screen.tsx` — Standalone-only branded startup with readiness and fallback.
- `apps/web/src/components/modal-sheet.test.tsx` — Interaction tests for ModalSheet focus trapping, Escape handling and pointer-drag dismissal.
- `apps/web/src/components/modal-sheet.tsx` — UI module: modal sheet; style in app/lifeos.css.
- `apps/web/src/components/native-app-chrome.tsx` — Mount visual-viewport and installed PWA native chrome runtime.
- `apps/web/src/components/native-current-navigation-contract.test.ts` — Regression tests for native current navigation contract.
- `apps/web/src/components/native-motion.test.tsx` — Checks pulling, closing, swapping and typed-text protection of sheets.
- `apps/web/src/components/native-motion.tsx` — Installs the motion every screen shares: sheets, lists and segmented controls.
- `apps/web/src/components/navigation-instant-density.test.ts` — Instant scroll restoration and idle screen prewarming regression checks.
- `apps/web/src/components/navigation.test.tsx` — Regression tests for navigation.
- `apps/web/src/components/navigation.tsx` — Customizable tabs (up to 5) plus profile button, `tabFor`, `tabKeyFor`, inline tab editor, touch-release and swipe navigation.
- `apps/web/src/components/orca-bar.test.tsx` — Tests for Tide's strip celebrations, hidden-strip queueing, and hold menu.
- `apps/web/src/components/orca-bar.tsx` — Tide's celebration toasts, and its strip for a tab bar without Tide.
- `apps/web/src/components/orca-model.ts` — Tide's 3D model: loading, bending, eyes, mouth and light. Shared by the portraits and the ocean.
- `apps/web/src/components/orca-renderer.ts` — Draws the small portraits of Tide: swimming, turns, tricks and motion controls.
- `apps/web/src/components/orca-scene.tsx` — SVG orca, water, hoop, fish and splash; `data-act` picks the CSS animation in lifeos.css.
- `apps/web/src/components/outlook-ics-import.test.tsx` — Regression tests for Outlook ICS file import, recurrence limits and duplicate prevention.
- `apps/web/src/components/outlook-ics-import.tsx` — UI module: outlook ics import; style in app/lifeos.css.
- `apps/web/src/components/personal-profile-bootstrap.test.tsx` — Regression tests for authoritative profile seeding, retries, completion markers and cross-tab locking.
- `apps/web/src/components/personal-profile-bootstrap.tsx` — Seeds a profile's authoritative personal state on first load; renders nothing.
- `apps/web/src/components/pod-demo.tsx` — Starts the app for a visitor and tells the website what they do.
- `apps/web/src/components/pod-icon.tsx` — A Home Screen icon drawn live.
- `apps/web/src/components/pod-mark.tsx` — Renders the Pod mark in the current colors.
- `apps/web/src/components/pod-stats-notice.tsx` — The one-time note that Pod counts opened screens; starts the counter.
- `apps/web/src/components/pod-stats.tsx` — The Pod stats page: screens, days and features per person, what nobody opened, the switch and deleting.
- `apps/web/src/components/profile-lock-notice.test.tsx` — The lock banners show once and to the right devices, and signing out removes every saved copy of the list.
- `apps/web/src/components/profile-lock-notice.tsx` — The banner before a lock starts, and what To Do shows instead of a list this device can’t open.
- `apps/web/src/components/profile-lock-settings.tsx` — Settings → Lock with Face ID: setup, recovery code, devices, passkeys, sign out and turning it off.
- `apps/web/src/components/radio-keys.ts` — Arrow, Home and End keys shared by the radio groups in Settings.
- `apps/web/src/components/rolling-number.tsx` — A number whose digits roll to their next value; read out as one number.
- `apps/web/src/components/roommates-view.tsx` — Chores tab: SimpleChores by default, or SuiteChoresBoard + added shared chores + private ChoreBoard in Detailed layout.
- `apps/web/src/components/routine-details-form.tsx` — UI module: routine details form; style in app/lifeos.css.
- `apps/web/src/components/routine-proposal-review.tsx` — UI module: routine proposal review; style in app/lifeos.css.
- `apps/web/src/components/routine-sheet.tsx` — UI module: routine sheet; style in app/lifeos.css.
- `apps/web/src/components/service-worker-registrar.test.ts` — Regression tests for service worker registrar.
- `apps/web/src/components/service-worker-registrar.tsx` — PWA service-worker registration and legacy push retirement.
- `apps/web/src/components/settings-customize.tsx` — Settings Look, Tabs, Gym and Chores layout/split/unit, and Tide customization controls.
- `apps/web/src/components/settings-routines.test.tsx` — Regression tests for settings routines.
- `apps/web/src/components/settings-view.tsx` — Settings screen: sticky section nav, SettingsCustomize, calendar/device settings, routines and preference reset.
- `apps/web/src/components/simple-chores.tsx` — Simple Chores checklist (Yours, Anyone, Roommates) and shared-chore add/edit/reassign form and hold menu.
- `apps/web/src/components/simple-gym.tsx` — Simple Gym workout preview, training week, exercise details, routine switcher and hold menu.
- `apps/web/src/components/simple-screens.test.tsx` — Component and preference tests for Simple Gym, Simple Chores, Settings customization, hold menus and tab editing.
- `apps/web/src/components/simple-todo-task-document.tsx` — UI module: simple todo task document; style in app/lifeos.css.
- `apps/web/src/components/simple-todo-task-list-date.test.tsx` — Mounted and retained To Do due-label rollover, DST, and shared midnight subscription tests.
- `apps/web/src/components/simple-todo-task-list.tsx` — Editable task rows, checkboxes, drag support, task details.
- `apps/web/src/components/simple-todo-view.test.tsx` — Regression tests for simple todo view.
- `apps/web/src/components/simple-todo-view.tsx` — To Do UI, flat mobile menu, composer connection, Completed state.
- `apps/web/src/components/suite-chores-board.tsx` — Shared suite rotation: Yours this week, Suite this week and this month (rewards live in Tide's sheet).
- `apps/web/src/components/suite-clock.test.tsx` — Regression tests for shared-suite period rollovers across midnight and weekly/monthly boundaries.
- `apps/web/src/components/task-editor-press.ts` — Shares the app shell’s press handlers for task editors with Home, search and To Do.
- `apps/web/src/components/tide-ocean.test.ts` — The still picture of a trick shows what it lets go of, every time.
- `apps/web/src/components/tide-ocean.ts` — WebGL ocean: water by the hour, Tide steering itself, following a finger, tricks and bubbles.
- `apps/web/src/components/tide-view.test.tsx` — Tests Tide's screen: greeting once, reacting live, showing off something new, panels and renaming.
- `apps/web/src/components/tide-view.tsx` — Tide's full screen: goals, news line, toys, five panels, postcard. Never scrolls.
- `apps/web/src/components/tide-water.tsx` — Stacks the water, the world and Tide, with the drawn Tide as fallback. Used by the screen and the website demo.
- `apps/web/src/components/tide-world.tsx` — Drawings of what weekly goals bring to Tide's home, in the water and small in the World panel.
- `apps/web/src/components/todo-document-editor.tsx` — Writing page, document menus, formatting toolbar, and heading outline.
- `apps/web/src/components/todo-document-tools.tsx` — Find and replace, links, menu interactions, and file exports.
- `apps/web/src/components/todo-task-actions.test.tsx` — Regression tests for todo task actions.
- `apps/web/src/components/todo-task-actions.tsx` — UI module: todo task actions; style in app/lifeos.css.
- `apps/web/src/components/todo-task-composer.test.tsx` — Regression tests for todo task composer.
- `apps/web/src/components/todo-task-composer.tsx` — One per-list draft-preserving, multiline add-task composer.
- `apps/web/src/components/todo-workspace.test.tsx` — Task drafts survive opening the document.
- `apps/web/src/components/todo-workspace.tsx` — To Do navigation between the document, scheduled lists, and Track.
- `apps/web/src/components/touch-click.tsx` — iPhone's light click for buttons that finish something, through an invisible native switch.
- `apps/web/src/components/tracker-dashboard-controls.tsx` — UI module: tracker dashboard controls; style in app/lifeos.css.
- `apps/web/src/components/tracker-dashboard-sections.tsx` — UI module: tracker dashboard sections; style in app/lifeos.css.
- `apps/web/src/components/tracker-dashboard-v2.test.ts` — Regression tests for tracker dashboard v2.
- `apps/web/src/components/tracker-dashboard-v2.tsx` — UI module: tracker dashboard v2; style in app/lifeos.css.
- `apps/web/src/components/unified-lifeos-shell.test.ts` — Regression tests for unified lifeos shell.
- `apps/web/src/components/use-managed-modal-keyboard.test.tsx` — Web accessibility regression for modal focus transfer, Tab wrapping, Escape and opener restoration.
- `apps/web/src/components/use-managed-modal-keyboard.ts` — Web UI keyboard/focus owner for the non-native event editor.
- `apps/web/src/components/utd-campus-loading.tsx` — UI module: utd campus loading; style in app/lifeos.css.
- `apps/web/src/components/utd-campus-panel.tsx` — Independent UTD source loading, campus and dining composition.
- `apps/web/src/components/utd-campus-refresh.test.tsx` — Regression tests for hidden-tab polling, cache-aware resume, and campus refresh cleanup.
- `apps/web/src/components/utd-campus-types.ts` — UI module: utd campus types; style in app/lifeos.css.
- `apps/web/src/components/utd-dining-fast.test.ts` — Regression tests for utd dining fast.
- `apps/web/src/components/utd-dining-panel.test.tsx` — Dining Hall West interaction regressions for meal selection, day rollover, retries, and cached menu recovery.
- `apps/web/src/components/utd-dining-panel.tsx` — Dining menu cached first paint, background refresh, station ordering.
- `apps/web/src/components/utd-gym-panel.tsx` — Gym tab entry: renders `SimpleGym` in Simple layout or full `RcwGymPanel` in Detailed layout.
- `apps/web/src/components/utd-hours-panel.test.tsx` — Regression tests for UTD Campus hours filtering, live open/closed status and fallback behavior.
- `apps/web/src/components/utd-hours-panel.tsx` — UTD Hours UI with facility/day lookup and fallback states.
- `apps/web/src/components/utd-hub.test.ts` — Regression tests for utd hub.
- `apps/web/src/components/utd-hub.tsx` — Gym, Dining and Campus hours sections, retained section state, Back from Campus hours.
- `apps/web/src/components/utd-scroll-restoration.test.tsx` — Runtime regression tests for scroll callbacks after rapid UTD navigation and unmount.
- `apps/web/src/components/workspace-personal-state-sync.contract.test.ts` — Regression tests for workspace personal state sync contract.
- `apps/web/src/components/workspace-personal-state-sync.tsx` — UI module: workspace personal state sync; style in app/lifeos.css.

## apps/web/src/lib/AGENTS.md

- `apps/web/src/lib/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/lib.

## apps/web/src/lib/academics

- `apps/web/src/lib/academics/academic-record.test.ts` — Regression tests for academic record.
- `apps/web/src/lib/academics/academic-record.ts` — Reusable academics module: academic record.
- `apps/web/src/lib/academics/academic-workspace.test.ts` — Regression tests for academic workspace.
- `apps/web/src/lib/academics/academic-workspace.ts` — Reusable academics module: academic workspace.
- `apps/web/src/lib/academics/course-model.ts` — Reusable academics module: course model.

## apps/web/src/lib/brand

- `apps/web/src/lib/brand/brand.test.ts` — Icon files, colors, manifests and the first launch.
- `apps/web/src/lib/brand/first-launch.ts` — The vibe a new install takes from its icon.
- `apps/web/src/lib/brand/front-door-keys.ts` — Device-wide storage keys of the website and the icon.
- `apps/web/src/lib/brand/manifest.ts` — What a page installs: manifest, icon and launch images of one icon.
- `apps/web/src/lib/brand/mark.ts` — The Pod mark and the 18 icons: drawings and colors.

## apps/web/src/lib/commands

- `apps/web/src/lib/commands/life-change-client.test.ts` — Regression tests for life change client.
- `apps/web/src/lib/commands/life-change-client.ts` — Reusable commands module: life change client.

## apps/web/src/lib/dates

- `apps/web/src/lib/dates/__tests__/calendar.test.ts` — Regression tests for calendar.
- `apps/web/src/lib/dates/calendar-preferences.test.ts` — Regression tests for calendar preferences.
- `apps/web/src/lib/dates/calendar.ts` — Reusable dates module: calendar.
- `apps/web/src/lib/dates/display-date.test.ts` — Regression tests for display date.
- `apps/web/src/lib/dates/display-date.ts` — Reusable dates module: display date.
- `apps/web/src/lib/dates/due-day.test.ts` — Due days saved and shown across time zones and clock changes.
- `apps/web/src/lib/dates/due-day.ts` — The Dallas day a task is due: how it is saved and how older saved values are read.
- `apps/web/src/lib/dates/use-local-day.ts` — Shared local-midnight subscription for Today and overdue labels with Activity resume and focus handling.

## apps/web/src/lib/demo

- `apps/web/src/lib/demo/demo-boot.ts` — In-memory storage for the frame, before the app runs.
- `apps/web/src/lib/demo/demo-campus.ts` — Sample events, menu, dining places and campus hours.
- `apps/web/src/lib/demo/demo-messages.ts` — What the website and the demo say to each other.
- `apps/web/src/lib/demo/demo-profile.ts` — The visitor’s sample workouts, classes and tasks.
- `apps/web/src/lib/demo/demo-server.ts` — Pod’s server for one visitor, in memory.
- `apps/web/src/lib/demo/demo-suite.test.ts` — The sample week adds up on any day, and names nobody real.
- `apps/web/src/lib/demo/demo-suite.ts` — Invented roommates and their chores and workouts.

## apps/web/src/lib/events

- `apps/web/src/lib/events/dallas-feed.test.ts` — Paging, missing pages and odd entries.
- `apps/web/src/lib/events/dallas-feed.ts` — Fetches every page of each Dallas source, or none of it.
- `apps/web/src/lib/events/dallas-sources.test.ts` — Checks those parsers on real shapes and on nonsense.
- `apps/web/src/lib/events/dallas-sources.ts` — Parsers for Visit Plano, Downtown Dallas, Grandscape and home games.
- `apps/web/src/lib/events/event-links.test.ts` — Calendar files and links, refused input, and wording.
- `apps/web/src/lib/events/event-links.ts` — Apple and Google Calendar links, the calendar file and directions.
- `apps/web/src/lib/events/event-text.test.ts` — Tests for reading event titles, prices and search text from campus and Dallas feeds.
- `apps/web/src/lib/events/event-text.ts` — How an event's time, place and price read, in Dallas time.
- `apps/web/src/lib/events/hidden-events.ts` — Events marked Not for me on this device, shared by Events and Home.
- `apps/web/src/lib/events/picks.test.ts` — Each picking rule, the sections and the filters.
- `apps/web/src/lib/events/picks.ts` — What Events shows and in which order: kinds, prices, what is left out, sections.
- `apps/web/src/lib/events/use-events.test.ts` — Partial lists never replace a saved whole one.
- `apps/web/src/lib/events/use-events.ts` — Loads campus and Dallas apart, keeps whole lists, merges duplicates.

## apps/web/src/lib/gym

- `apps/web/src/lib/gym/gym-cardio.test.ts` — Regression tests for gym cardio.
- `apps/web/src/lib/gym/gym-coach.test.ts` — Tests every rule for the next weight, the filled-in plan, the order of sets and what went up.
- `apps/web/src/lib/gym/gym-coach.ts` — The next weight and reps (double progression), filling a workout with them, the next set, gains since last time.
- `apps/web/src/lib/gym/gym-damaged-history.test.ts` — Tests for repairing one damaged past workout without losing the others or its raw text.
- `apps/web/src/lib/gym/gym-form.test.ts` — Coverage and mapping checks for built-in strength exercises.
- `apps/web/src/lib/gym/gym-form.ts` — Original two-position Gym diagrams, movement cues and exercise references.
- `apps/web/src/lib/gym/gym-history-repeat.test.ts` — Regression tests for repeating saved Gym workouts without relying on edited routines.
- `apps/web/src/lib/gym/gym-intelligence.test.ts` — Regression tests for gym intelligence.
- `apps/web/src/lib/gym/gym-intelligence.ts` — Reusable gym module: gym intelligence.
- `apps/web/src/lib/gym/gym-merge-finished.test.ts` — Regression tests for merging finished and concurrent active Gym workouts across sync conflicts.
- `apps/web/src/lib/gym/gym-merge-sessions.test.ts` — Tests for joining two copies of one workout, late edits and a Gym that began empty.
- `apps/web/src/lib/gym/gym-model.ts` — Reusable gym module: gym model.
- `apps/web/src/lib/gym/gym-native-preferences.ts` — Reusable gym module: gym native preferences.
- `apps/web/src/lib/gym/gym-open-request.test.ts` — Regression checks for Gym start/resume requests dispatched before the workout UI mounts.
- `apps/web/src/lib/gym/gym-open-request.ts` — Holds the pending Gym open/routine intent across on-demand component loading.
- `apps/web/src/lib/gym/gym-plan.test.ts` — Personal plan combinations, equipment and edit preservation tests.
- `apps/web/src/lib/gym/gym-plan.ts` — Simple Gym personal plan templates and stable routine IDs.
- `apps/web/src/lib/gym/gym-surface-helpers.test.ts` — Regression tests for gym surface helpers.
- `apps/web/src/lib/gym/gym-surface-helpers.ts` — Reusable gym module: gym surface helpers.
- `apps/web/src/lib/gym/gym-swaps.test.ts` — Tests for Gym exercise swap ranking and available equipment.
- `apps/web/src/lib/gym/gym-swaps.ts` — Gym movement families and ordering of session-only replacements.
- `apps/web/src/lib/gym/gym-training.test.ts` — Gym tests for rolling report windows, warm-up loads and previous set alignment.
- `apps/web/src/lib/gym/gym-training.ts` — Gym training report aggregation, warm-up calculator and previous set matching.
- `apps/web/src/lib/gym/gym-units.test.ts` — Regression tests for Gym lb/kg conversion across sets, logs and conflict merges.
- `apps/web/src/lib/gym/joel-program.test.ts` — Regression tests for Joel’s shareable three-day workout program and isolated copies.
- `apps/web/src/lib/gym/rec-center-west-program.test.ts` — Regression tests for Rec Center West templates, RCW-only equipment and fresh-ID copies.
- `apps/web/src/lib/gym/rec-center-west-program.ts` — Published Rec Center West routine templates and facility details for copyable dumbbell/cardio/court workouts.
- `apps/web/src/lib/gym/use-gym-runtime.test.tsx` — Regression tests for stale, disabled, and current Gym geolocation auto-open callbacks.
- `apps/web/src/lib/gym/use-gym-runtime.ts` — Reusable gym module: use gym runtime.

## apps/web/src/lib/haptics.test.ts

- `apps/web/src/lib/haptics.test.ts` — Regression tests for touch feedback and gesture filtering.

## apps/web/src/lib/haptics.ts

- `apps/web/src/lib/haptics.ts` — Device-local vibration preference, feedback patterns, and gesture classification.

## apps/web/src/lib/hooks

- `apps/web/src/lib/hooks/use-app-navigation-history.test.tsx` — Regression tests for navigation history, Back state and UTD hash synchronization.
- `apps/web/src/lib/hooks/use-app-navigation.test.ts` — Regression tests for use app navigation.
- `apps/web/src/lib/hooks/use-app-navigation.ts` — History, URL, tab restoration and scroll state; `resolveView` redirects retired view IDs.
- `apps/web/src/lib/hooks/use-desktop.ts` — The layout breakpoint for TypeScript; keep equal to section 6 of lifeos.css.
- `apps/web/src/lib/hooks/use-favorite-dishes.ts` — Dining owns per-profile favorite names and change notifications shared with Home.
- `apps/web/src/lib/hooks/use-lifeos-calendar-session.test.tsx` — The day a new item starts on follows midnight and nights in the background.
- `apps/web/src/lib/hooks/use-lifeos-calendar-session.ts` — Reusable hooks module: use lifeos calendar session.
- `apps/web/src/lib/hooks/use-lifeos-editors.ts` — Reusable hooks module: use lifeos editors.
- `apps/web/src/lib/hooks/use-lifeos-store-offline-reads.test.tsx` — Regression tests for coalescing concurrent offline mutation reads and observing new edits on subsequent refreshes.
- `apps/web/src/lib/hooks/use-lifeos-store-ordering.test.tsx` — Regression tests for store event/task ordering and stale response protection.
- `apps/web/src/lib/hooks/use-lifeos-store-queue-concurrency.test.tsx` — Verifies durable offline writes invalidate overlapping stale queue reads without losing pending mutations.
- `apps/web/src/lib/hooks/use-lifeos-store-sync-contract.test.ts` — Regression tests for use lifeos store sync contract.
- `apps/web/src/lib/hooks/use-lifeos-store.ts` — Entity snapshot, cache, offline mutation and sync orchestration.
- `apps/web/src/lib/hooks/use-mobile-profiles-surface.ts` — Reusable hooks module: use mobile profiles surface.
- `apps/web/src/lib/hooks/use-shared-suite.test.tsx` — Tests for shared-suite optimistic queue projection, live updates and midnight period rollovers.
- `apps/web/src/lib/hooks/use-shared-suite.ts` — Shared-suite live sync (optimistic queue, snapshot cache, WebSockets, 60-second reconciliation), `SharedSuiteProvider`/`useSuite()` and `renamePet`.
- `apps/web/src/lib/hooks/use-shared-todos.ssr.test.tsx` — Regression tests for use shared todos ssr.
- `apps/web/src/lib/hooks/use-shared-todos.test.tsx` — The To Do queue keeps its order when the clock is set back.
- `apps/web/src/lib/hooks/use-shared-todos.ts` — To Do live updates, per-profile queue and local optimistic state.

## apps/web/src/lib/integrations

- `apps/web/src/lib/integrations/calendar-feed/ics-import.test.ts` — Regression tests for ics import.
- `apps/web/src/lib/integrations/calendar-feed/ics-import.ts` — Reusable integrations module: ics import.
- `apps/web/src/lib/integrations/calendar-feed/ics.test.ts` — Regression tests for ics.
- `apps/web/src/lib/integrations/calendar-feed/ics.ts` — Reusable integrations module: ics.
- `apps/web/src/lib/integrations/utd/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/lib/integrations/utd.
- `apps/web/src/lib/integrations/utd/README.md` — Explanatory reference for apps/web/src/lib/integrations/utd.
- `apps/web/src/lib/integrations/utd/acm.test.ts` — Regression tests for acm.
- `apps/web/src/lib/integrations/utd/acm.ts` — Reusable integrations module: acm.
- `apps/web/src/lib/integrations/utd/campus-presentation.ts` — Reusable integrations module: campus presentation.
- `apps/web/src/lib/integrations/utd/campus-status.test.ts` — Regression tests for campus status.
- `apps/web/src/lib/integrations/utd/campus-status.ts` — Reusable integrations module: campus status.
- `apps/web/src/lib/integrations/utd/client-view-cache.test.ts` — Regression tests for client view cache.
- `apps/web/src/lib/integrations/utd/client-view-cache.ts` — Daily-keyed UTD Dining and other campus snapshot caches.
- `apps/web/src/lib/integrations/utd/clubs.test.ts` — Regression tests for clubs.
- `apps/web/src/lib/integrations/utd/clubs.ts` — Reusable integrations module: clubs.
- `apps/web/src/lib/integrations/utd/dining-menu.ts` — Dine On Campus menu request, shared by the API route and the Worker store.
- `apps/web/src/lib/integrations/utd/dining-status.test.ts` — Regression tests for dining status.
- `apps/web/src/lib/integrations/utd/dining-status.ts` — Reusable integrations module: dining status.
- `apps/web/src/lib/integrations/utd/dining.test.ts` — Regression tests for dining.
- `apps/web/src/lib/integrations/utd/dining.ts` — Reusable integrations module: dining.
- `apps/web/src/lib/integrations/utd/localist.test.ts` — Regression tests for localist.
- `apps/web/src/lib/integrations/utd/localist.ts` — Reusable integrations module: localist.
- `apps/web/src/lib/integrations/utd/place-search.test.ts` — Regression tests for place search.
- `apps/web/src/lib/integrations/utd/place-search.ts` — Reusable integrations module: place search.
- `apps/web/src/lib/integrations/utd/registry.test.ts` — Regression tests for registry.
- `apps/web/src/lib/integrations/utd/registry.ts` — Reusable integrations module: registry.
- `apps/web/src/lib/integrations/utd/sidearm.test.ts` — Regression tests for sidearm.
- `apps/web/src/lib/integrations/utd/sidearm.ts` — Reusable integrations module: sidearm.
- `apps/web/src/lib/integrations/utd/specialty-pages.test.ts` — Regression tests for specialty pages.
- `apps/web/src/lib/integrations/utd/specialty-pages.ts` — Reusable integrations module: specialty pages.
- `apps/web/src/lib/integrations/utd/upcoming-radar.test.ts` — Regression tests for upcoming radar.
- `apps/web/src/lib/integrations/utd/upcoming-radar.ts` — Reusable integrations module: upcoming radar.
- `apps/web/src/lib/integrations/utd/upcoming-sources.test.ts` — Regression tests for upcoming sources.
- `apps/web/src/lib/integrations/utd/upcoming-sources.ts` — Reusable integrations module: upcoming sources.

## apps/web/src/lib/items

- `apps/web/src/lib/items/item-form-defaults.ts` — Reusable items module: item form defaults.
- `apps/web/src/lib/items/item-operations.test.ts` — Regression tests for item operations.
- `apps/web/src/lib/items/item-operations.ts` — Reusable items module: item operations.

## apps/web/src/lib/navigation

- `apps/web/src/lib/navigation/list-preload.ts` — To Do owns the shared document and Track imports for press and activation.
- `apps/web/src/lib/navigation/restore-scroll.ts` — Navigation restores saved scroll positions as delayed content grows and stops on the first input.
- `apps/web/src/lib/navigation/view-preload.ts` — Idle and intent preloading of secondary view JavaScript.

## apps/web/src/lib/offline

- `apps/web/src/lib/offline/offline-mutation-events.ts` — Reusable offline module: offline mutation events.
- `apps/web/src/lib/offline/offline-mutation-queue.test.ts` — Regression tests for offline mutation queue.
- `apps/web/src/lib/offline/offline-mutation-queue.ts` — Reusable offline module: offline mutation queue.
- `apps/web/src/lib/offline/offline-mutation-rollback.test.ts` — Regression tests for offline mutation rollback.
- `apps/web/src/lib/offline/offline-mutation-rollback.ts` — Reusable offline module: offline mutation rollback.

## apps/web/src/lib/personalization

- `apps/web/src/lib/personalization/arav-profile.ts` — Reusable personalization module: arav profile.
- `apps/web/src/lib/personalization/joel-profile.ts` — Reusable personalization module: joel profile.
- `apps/web/src/lib/personalization/josh-courses.ts` — Reusable personalization module: josh courses.
- `apps/web/src/lib/personalization/josh-fall-2026-schedule.ts` — Reusable personalization module: josh fall 2026 schedule.
- `apps/web/src/lib/personalization/josh-profile.ts` — Reusable personalization module: josh profile.
- `apps/web/src/lib/personalization/personal-profile.test.ts` — Regression tests for personal profile.
- `apps/web/src/lib/personalization/personal-profile.ts` — Reusable personalization module: personal profile.
- `apps/web/src/lib/personalization/profile-access.test.ts` — Regression tests for the Joel/Arav basic-profile route guard and profile resolution.
- `apps/web/src/lib/personalization/profile-access.ts` — Active profile id (`activeProfileId`, `browserActiveProfileId`).
- `apps/web/src/lib/personalization/profile-courses.ts` — Reusable personalization module: profile courses.
- `apps/web/src/lib/personalization/profile-personal-state.test.ts` — Regression tests for profile personal state.

## apps/web/src/lib/planning

- `apps/web/src/lib/planning/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/lib/planning.
- `apps/web/src/lib/planning/calendar-availability.test.ts` — Regression tests for calendar availability.
- `apps/web/src/lib/planning/calendar-availability.ts` — Reusable planning module: calendar availability.
- `apps/web/src/lib/planning/planning-basics.test.ts` — Regression tests for planning basics.
- `apps/web/src/lib/planning/planning-window.test.ts` — Tests that a planning window covers the whole local day when the clocks change.
- `apps/web/src/lib/planning/planning-window.ts` — The start and end of a local day, for scheduling requests.
- `apps/web/src/lib/planning/transition-time.test.ts` — Regression tests for transition time.
- `apps/web/src/lib/planning/transition-time.ts` — Reusable planning module: transition time.

## apps/web/src/lib/preferences

- `apps/web/src/lib/preferences/appearance-theme-color-contract.test.ts` — Regression tests for appearance theme color contract.
- `apps/web/src/lib/preferences/appearance.ts` — Reusable preferences module: appearance.
- `apps/web/src/lib/preferences/personal-state-events.ts` — Reusable preferences module: personal state events.
- `apps/web/src/lib/preferences/preferences.test.ts` — Regression tests for preferences.
- `apps/web/src/lib/preferences/preferences.ts` — Profile preferences model and normalizer (`tabs`, `startTab`, layouts, `tideBar`, `accent`, `textSize`, planning rules).
- `apps/web/src/lib/preferences/solar-appearance.test.ts` — Seasonal automatic-theme regression checks.
- `apps/web/src/lib/preferences/solar-appearance.ts` — Dallas sunrise/sunset calculation shared with bootstrap.
- `apps/web/src/lib/preferences/use-lifeos-preferences.ts` — Profile preference hook, cross-tab sync, and `PreferencesProvider`/`usePreferences` context.
- `apps/web/src/lib/preferences/use-optional-sections.ts` — Reusable preferences module: use optional sections.
- `apps/web/src/lib/preferences/vibes.ts` — Ready-made looks, and which one matches a profile's choices.

## apps/web/src/lib/profile-lock

- `apps/web/src/lib/profile-lock/profile-lock-client.ts` — The app’s requests for "Lock with Face ID" and the browser’s passkey prompts.
- `apps/web/src/lib/profile-lock/protocol.ts` — Names, status shape and recovery-code format shared by the app and the Worker for "Lock with Face ID".

## apps/web/src/lib/pwa

- `apps/web/src/lib/pwa/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/lib/pwa.
- `apps/web/src/lib/pwa/burst.ts` — The small spray when a chore, task or set is finished.
- `apps/web/src/lib/pwa/dock-lens.ts` — The tab bar's highlight: flows between tabs and follows a finger.
- `apps/web/src/lib/pwa/editor-recovery.test.ts` — Regression tests for editor recovery.
- `apps/web/src/lib/pwa/editor-recovery.ts` — Reusable pwa module: editor recovery.
- `apps/web/src/lib/pwa/entrance.test.ts` — Checks which blocks arrive, late content, and screens still on their way.
- `apps/web/src/lib/pwa/entrance.ts` — Brings a tab's content in block by block from the side it is on.
- `apps/web/src/lib/pwa/fixtures/sw-without-records.txt` — The service worker phones had until December 2026, kept to test upgrades and rollbacks.
- `apps/web/src/lib/pwa/icon-titles.test.ts` — Tests that a mouse sees an icon button’s name, and that words and own hints are left alone.
- `apps/web/src/lib/pwa/icon-titles.ts` — Shows the name of an icon-only button under a mouse, from its accessible name.
- `apps/web/src/lib/pwa/list-motion.test.ts` — Checks which rows glide, and when a list should change at once.
- `apps/web/src/lib/pwa/list-motion.ts` — Glides list rows to their new places when one is added, finished, removed or moved.
- `apps/web/src/lib/pwa/motion-tokens.test.ts` — Checks that speeds are read as written and as the build shortens them.
- `apps/web/src/lib/pwa/motion-tokens.ts` — Reads the motion curve and speeds from lifeos.css for scripted motion.
- `apps/web/src/lib/pwa/native-app-chrome-gestures.ts` — Reusable pwa module: native app chrome gestures.
- `apps/web/src/lib/pwa/native-app-chrome-runtime.ts` — Installed app keyboard, viewport and native gesture lifecycle.
- `apps/web/src/lib/pwa/native-touch-gestures.test.ts` — Regression tests for native touch gestures.
- `apps/web/src/lib/pwa/native-touch-gestures.ts` — Reusable pwa module: native touch gestures.
- `apps/web/src/lib/pwa/reload-app.test.ts` — Tests that Reload waits for the service worker, but never forever.
- `apps/web/src/lib/pwa/reload-app.ts` — Reload that first asks the service worker to download the current app version.
- `apps/web/src/lib/pwa/screen-motion.test.ts` — Checks screen slides, swiping back, abandoned swipes and the fallback without view transitions.
- `apps/web/src/lib/pwa/screen-motion.ts` — How a full screen slides over a tab on phones and follows a swipe back.
- `apps/web/src/lib/pwa/segment-motion.test.ts` — Checks where a segmented highlight starts, including mid-slide.
- `apps/web/src/lib/pwa/segment-motion.ts` — Slides the highlight of a segmented control to the new choice.
- `apps/web/src/lib/pwa/service-worker-contract.test.ts` — Regression tests for service worker contract.
- `apps/web/src/lib/pwa/service-worker-releases.test.ts` — Saved files across releases: every stopping point, open pages, rollback, full storage and random runs (`SW_RUNS`).
- `apps/web/src/lib/pwa/service-worker-simulation.ts` — Test-only simulated browser and server for the release tests.
- `apps/web/src/lib/pwa/sheet-motion.ts` — How every sheet follows a finger and slides away when it closes.

## apps/web/src/lib/routines

- `apps/web/src/lib/routines/routine-operations.test.ts` — Regression tests for routine operations.
- `apps/web/src/lib/routines/routine-operations.ts` — Reusable routines module: routine operations.

## apps/web/src/lib/stats

- `apps/web/src/lib/stats/count.test.ts` — Counting, retries, offline, other phones and deleting, against a pretend Worker.
- `apps/web/src/lib/stats/count.ts` — Counts visits and uses on this device and sends them in batches that can be retried.
- `apps/web/src/lib/stats/pod-stats.test.ts` — What is a visit, what can be saved, folding days and what counts as unopened.
- `apps/web/src/lib/stats/pod-stats.ts` — The fixed list of counted names, their validation, and folding days for the page.
- `apps/web/src/lib/stats/use-counting.ts` — Whether this person is counted, for React.
- `apps/web/src/lib/stats/visits.ts` — The one definition of opening a screen.

## apps/web/src/lib/storage

- `apps/web/src/lib/storage/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/lib/storage.
- `apps/web/src/lib/storage/device-link-code.ts` — Validates typed pairing codes and invitations opened from a URL fragment.
- `apps/web/src/lib/storage/gym-sync-safety.test.ts` — Gym sync tests: lost replies, missing browser storage, first reads and deletions across app launches.
- `apps/web/src/lib/storage/gym-sync-survival.test.ts` — Randomized test: two phones with failing requests, kills and lost storage never lose a Gym set.
- `apps/web/src/lib/storage/indexed-db-snapshot-cache.ts` — Offline entity snapshots and mutation cache backed by IndexedDB.
- `apps/web/src/lib/storage/merge-state.test.ts` — Tests for merging edits, additions and deletions from two devices.
- `apps/web/src/lib/storage/merge-state.ts` — Three-way merge of a synced state that two devices changed.
- `apps/web/src/lib/storage/personal-state-client.ts` — Reusable storage module: personal state client.
- `apps/web/src/lib/storage/personal-state-edit-safety.test.ts` — Regression tests preventing remote personal-state hydration from overwriting dirty local edits.
- `apps/web/src/lib/storage/personal-state-reconnect.test.ts` — Regression tests for IndexedDB personal-state reconnection after iOS closes the database.
- `apps/web/src/lib/storage/personal-state-workspace-scope-contract.test.ts` — Regression tests for personal state workspace scope contract.
- `apps/web/src/lib/storage/profile-storage.test.ts` — Regression tests for profile storage.
- `apps/web/src/lib/storage/profile-storage.ts` — Profile-scoped browser storage API and compatibility prefixes.
- `apps/web/src/lib/storage/profile-todos-routing.test.ts` — Regression tests for profile todos routing.
- `apps/web/src/lib/storage/profile-todos-routing.ts` — Validate shared-To-Do profile/workspace routing headers and allowed profile IDs.
- `apps/web/src/lib/storage/profile-workspace-bridge.ts` — Reusable storage module: profile workspace bridge.
- `apps/web/src/lib/storage/shared-suite-live.ts` — WebSocket live updates for shared-suite snapshots with reconnect and heartbeat recovery.
- `apps/web/src/lib/storage/shared-suite.test.ts` — Regression tests for shared-suite operation parsing, projection, idempotency and routing.
- `apps/web/src/lib/storage/shared-suite.ts` — Validated shared-suite operations (`rename-pet`, shared chores), deterministic projection, queue storage and fixed suite routing.
- `apps/web/src/lib/storage/shared-todo-references.test.ts` — Verifies unchanged shared tasks retain identity while same-timestamp edits, additions, deletions and incoming order remain correct.
- `apps/web/src/lib/storage/shared-todos-live.test.ts` — Regression tests for shared todos live.
- `apps/web/src/lib/storage/shared-todos-live.ts` — Reusable storage module: shared todos live.
- `apps/web/src/lib/storage/shared-todos.ts` — Validate and project shared To Do operations onto task snapshots.
- `apps/web/src/lib/storage/unsent-changes.test.ts` — Checks that leaving a workspace waits for every queue, but not forever.
- `apps/web/src/lib/storage/unsent-changes.ts` — Sends everything waiting on this device before it changes workspace.
- `apps/web/src/lib/storage/use-workspace-personal-state-sync.test.tsx` — Deterministic concurrency regressions for hydration, foreground triggers, retries, pending writes, reconnect ordering and unmount cleanup.
- `apps/web/src/lib/storage/use-workspace-personal-state-sync.ts` — Reusable storage module: use workspace personal state sync.
- `apps/web/src/lib/storage/worker-repository.test.ts` — Regression tests for worker repository.
- `apps/web/src/lib/storage/worker-repository.ts` — Reusable storage module: worker repository.
- `apps/web/src/lib/storage/workspace-identity.ts` — Workspace identifier and header validation contract.
- `apps/web/src/lib/storage/workspace.test.ts` — Regression tests for workspace.
- `apps/web/src/lib/storage/workspace.ts` — Resolve and persist profile-specific workspace ID and bridge cookie.

## apps/web/src/lib/suite

- `apps/web/src/lib/suite/chore-stickers-client.ts` — Pod's requests to list, make and turn off stickers, and a sticker's address.
- `apps/web/src/lib/suite/chore-stickers.ts` — What a sticker is, and the chore it means at a given moment with the suite operations to finish or undo it.
- `apps/web/src/lib/suite/gamification.test.ts` — Regression tests for levels, weekly streaks, badges, quests, leaderboard and gym XP.
- `apps/web/src/lib/suite/gamification.ts` — Pure suite gamification derivations: levels, badges, forgiving weekly streaks, quests, leaderboard and gym XP.
- `apps/web/src/lib/suite/orca-memory.ts` — Device memory for Tide: celebrated moments, milestones and the last visit.
- `apps/web/src/lib/suite/orca.test.ts` — Tests for the orca model: stages, net-of-reversal counting, moods, the world, the hour and news since a visit.
- `apps/web/src/lib/suite/orca.ts` — Pure Tide model derived from the suite snapshot: name, stage, weekly fish/hoops, mood, tricks, world, hour, moments.
- `apps/web/src/lib/suite/post-xp.test.ts` — Regression tests for queue-first suite XP operations and corrupt-queue handling.
- `apps/web/src/lib/suite/post-xp.ts` — Queue-first posting and flushing of suite XP events from Gym finishes, reversals and restores.
- `apps/web/src/lib/suite/qr-code.test.ts` — Codes match another encoder's for every size used.
- `apps/web/src/lib/suite/qr-code.ts` — Makes QR codes on the device, without a dependency.
- `apps/web/src/lib/suite/sticker-paper.test.ts` — Wrapping long chore names on printed stickers.
- `apps/web/src/lib/suite/sticker-paper.ts` — Draws stickers as Letter pages for the preview, the printer and the share sheet.
- `apps/web/src/lib/suite/suite-model.test.ts` — Regression tests for suite templates, deterministic rotation fairness and period windows.
- `apps/web/src/lib/suite/suite-model.ts` — Suite chore templates and the deterministic three-person rotation over weekly/monthly periods.
- `apps/web/src/lib/suite/tide-postcard.ts` — Draws the weekly postcard and hands it to the share sheet.
- `apps/web/src/lib/suite/tide-room.test.ts` — A valid, small model for every stage of growth.
- `apps/web/src/lib/suite/tide-room.ts` — Which AR model fits Tide's stage, and whether this device can open it.
- `apps/web/src/lib/suite/tide-sounds.ts` — Tide's clicks, whistles, splashes and sea, made in code on any audio context.
- `apps/web/src/lib/suite/tide-tilt.test.ts` — Axis signs, landscapes, lying flat and shakes.
- `apps/web/src/lib/suite/tide-tilt.ts` — Which way is down on the screen, shake detection and motion permission for Tide's water.
- `apps/web/src/lib/suite/tide-voice.ts` — When Tide may be heard: the device setting, its screen, the background and starting on a touch.
- `apps/web/src/lib/suite/use-tide.ts` — What the strip and the screen say about Tide for the person holding the phone.

## apps/web/src/lib/todos

- `apps/web/src/lib/todos/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/lib/todos.
- `apps/web/src/lib/todos/README.md` — To Do model, composer, optimistic queue, migration and UI ownership flow.
- `apps/web/src/lib/todos/chore-model.test.ts` — Regression tests for private chore metadata parsing and next-due recurrence calculation.
- `apps/web/src/lib/todos/chore-model.ts` — Reusable todos module: chore model.
- `apps/web/src/lib/todos/finish-chore.test.ts` — Next-round rules for finishing and reopening private chores.
- `apps/web/src/lib/todos/finish-chore.ts` — Applies a private chore check and its next round as one change, for the Worker and offline queue; finds rounds lost earlier.
- `apps/web/src/lib/todos/private-chores.ts` — Add, change, finish and delete this profile's private chores, for Chores and Home.
- `apps/web/src/lib/todos/simple-todo-model.test.ts` — Regression tests for simple todo model.
- `apps/web/src/lib/todos/simple-todo-model.ts` — Task list markers, ordering, due dates, and classification.
- `apps/web/src/lib/todos/simple-todo-persistence.test.ts` — Regression tests for simple todo persistence.
- `apps/web/src/lib/todos/simple-todo-persistence.ts` — Reusable todos module: simple todo persistence.
- `apps/web/src/lib/todos/todo-document-import.ts` — One-time, atomic import of scheduled task text into private rich documents.
- `apps/web/src/lib/todos/todo-document-recovery.test.ts` — Restyling against edits elsewhere in both orders, retries, undo, older versions, and seeded random convergence.
- `apps/web/src/lib/todos/todo-document-recovery.ts` — Puts back text a merge would remove without its sender having seen it.
- `apps/web/src/lib/todos/todo-document-session.test.ts` — Reopening with unsent words, edits during a save, older Workers, and the size-limit retry.
- `apps/web/src/lib/todos/todo-document-session.ts` — Workspace editor session, IndexedDB log, and network reconciliation.
- `apps/web/src/lib/todos/todo-document-unsent.ts` — Sends writing a closed To Do document still holds, without loading the editor in Settings.
- `apps/web/src/lib/todos/todo-document.test.ts` — Concurrent edits, replay, offline deletions, and invalid updates.
- `apps/web/src/lib/todos/todo-document.ts` — Initial document identity, update comparison, and binary merge.
- `apps/web/src/lib/todos/todo-draft.test.ts` — Regression tests for todo draft.
- `apps/web/src/lib/todos/todo-draft.ts` — Multiline draft parsing, validation and partial-failure preservation.
- `apps/web/src/lib/todos/todo-local-store.test.ts` — Regression tests for todo local store.
- `apps/web/src/lib/todos/todo-local-store.ts` — To Do local queue, snapshot cache, and migration markers.
- `apps/web/src/lib/todos/use-chore-view.ts` — Persist the active Chores filter/view for the current profile.
- `apps/web/src/lib/todos/use-simple-todo-lists.ts` — To Do selected list and list creation/removal presentation state.
- `apps/web/src/lib/todos/use-simple-todo-task-actions.ts` — Reusable todos module: use simple todo task actions.
- `apps/web/src/lib/todos/use-simple-todo-task-creation.test.tsx` — Regression tests for inline task creation, multiline paste and draft preservation on errors.
- `apps/web/src/lib/todos/use-simple-todo-task-creation.ts` — Task creation and migration, preserving drafts across errors.

## apps/web/src/lib/trackers

- `apps/web/src/lib/trackers/tracker-model.ts` — Reusable trackers module: tracker model.
- `apps/web/src/lib/trackers/tracker-storage.ts` — Reusable trackers module: tracker storage.
- `apps/web/src/lib/trackers/use-tracker-dashboard-state.test.tsx` — Regression tests for Track dashboard state loading, completion and midnight rollover.
- `apps/web/src/lib/trackers/use-tracker-dashboard-state.ts` — Reusable trackers module: use tracker dashboard state.

## apps/web/src/lib/work-sessions

- `apps/web/src/lib/work-sessions/use-free-finished-time.test.tsx` — Which sessions are freed, the wait for an undo, and that planning sees the time as free.
- `apps/web/src/lib/work-sessions/use-free-finished-time.ts` — Frees time reserved for a task once it is finished; joins the shared list with the device's work sessions.
- `apps/web/src/lib/work-sessions/work-session-operations.test.ts` — Regression tests for work session operations.
- `apps/web/src/lib/work-sessions/work-session-operations.ts` — Reusable work-sessions module: work session operations.

## apps/web/src/server

- `apps/web/src/server/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/server.
- `apps/web/src/server/adaptive-routine-planning.ts` — Server-side module: adaptive routine planning.
- `apps/web/src/server/adaptive-routine-production.test.ts` — Regression tests for adaptive routine production.
- `apps/web/src/server/deadline-pacing.test.ts` — Regression tests for deadline pacing.
- `apps/web/src/server/deadline-pacing.ts` — Server-side module: deadline pacing.
- `apps/web/src/server/entity-mutation-invalidation.test.ts` — Regression tests for entity mutation invalidation.
- `apps/web/src/server/entity-mutation-invalidation.ts` — Server-side module: entity mutation invalidation.
- `apps/web/src/server/life-change-proposals.test.ts` — Regression tests for life change proposals.
- `apps/web/src/server/life-change-proposals.ts` — Command proposal lifecycle and server-side decision validation.
- `apps/web/src/server/planning.test.ts` — Regression tests for planning.
- `apps/web/src/server/planning.ts` — Server-side module: planning.
- `apps/web/src/server/profile-lock-session.ts` — The sign-in cookie, its hash for the list, and the check of which page sent a request.
- `apps/web/src/server/routine-planning.test.ts` — Regression tests for routine planning.
- `apps/web/src/server/transition-reservations.test.ts` — Regression tests for transition reservations.
- `apps/web/src/server/transition-reservations.ts` — Server-side module: transition reservations.
- `apps/web/src/server/workspace-forward.test.ts` — Private routes and device pairing accept only a device's own workspace key.
- `apps/web/src/server/workspace-forward.ts` — Forward scoped API requests to authoritative Durable Object.

## apps/web/src/test

- `apps/web/src/test/read-source.ts` — read source project file.

## apps/web/src/types

- `apps/web/src/types/cloudflare-dom-compat.d.ts` — cloudflare dom compat d project file.

## apps/web/src/worker

- `apps/web/src/worker/AGENTS.md` — Scoped coding-agent instructions for apps/web/src/worker.
- `apps/web/src/worker/README.md` — SQLite Durable Object inheritance chain, routing, migrations and notification-retirement boundaries.
- `apps/web/src/worker/calendar-feed.test.ts` — Worker tests for calendar feed token storage, ICS rendering and regeneration.
- `apps/web/src/worker/chore-sticker-page.ts` — The small page a sticker opens, the sticker routes and the one check of who may use them.
- `apps/web/src/worker/chore-stickers.test.ts` — Scans through the real routes and suite: opening changes nothing, once per tap, undo, week change, renamed, removed, off.
- `apps/web/src/worker/chore-stickers.ts` — Saved stickers in the suite's Durable Object; a tap becomes an ordinary suite operation.
- `apps/web/src/worker/dining-menu-store.test.ts` — Sharing, freshness, back-off and cleanup of saved menus.
- `apps/web/src/worker/dining-menu-store.ts` — Shared saved copy of each day's menu, with back-off when the provider refuses.
- `apps/web/src/worker/events-store.test.ts` — Asks once, refreshes only what is old, survives a failing source.
- `apps/web/src/worker/events-store.ts` — One saved copy of each Dallas calendar for everyone, refreshed behind the answer.
- `apps/web/src/worker/lifeos-calendar-feed.ts` — Cloudflare Worker module: lifeos calendar feed; data compatible.
- `apps/web/src/worker/lifeos-device-link.ts` — Issues and redeems expiring, profile-bound device invitations.
- `apps/web/src/worker/lifeos-user-with-calendar-feed.ts` — Inherited Durable Object calendar feeds, availability and upcoming event source handling.
- `apps/web/src/worker/lifeos-user-with-personal-state.ts` — Inherited Durable Object routes for versioned personal-state namespaces.
- `apps/web/src/worker/lifeos-user-with-shared-suite.ts` — Authoritative shared-suite Durable Object: rotation instances, shared chores, idempotent ops, XP ledger and fan-out.
- `apps/web/src/worker/lifeos-user-with-shared-todos.ts` — Authoritative shared To Do, tombstones, migrations and fan-out.
- `apps/web/src/worker/lifeos-user.ts` — Main SQLite Durable Object implementation and authoritative state.
- `apps/web/src/worker/open-next-stub.ts` — Test stand-in for the generated OpenNext worker, so custom-worker.ts runs without a build.
- `apps/web/src/worker/pod-stats.test.ts` — Pod stats on real SQLite: retries, bad input, turning off, deleting, limits and stickers.
- `apps/web/src/worker/pod-stats.ts` — Saved daily counts per person, inside the shared-suite Durable Object.
- `apps/web/src/worker/private-chores.test.ts` — Private chore completion and one-time next-round recovery on real SQLite.
- `apps/web/src/worker/profile-lock-http.ts` — The Worker side of the lock: origin checks, device label, cookies, device links and the owner reset value.
- `apps/web/src/worker/profile-lock.test.ts` — Drives the real Worker entry, routes and objects with a software passkey through every route to a locked list.
- `apps/web/src/worker/profile-lock.ts` — The lock inside a list’s Durable Object: who may enter, passkeys, sessions, recovery code and waiting period.
- `apps/web/src/worker/shared-suite.test.ts` — The suite Durable Object: change times, wrong clocks and repairing saved snapshots.
- `apps/web/src/worker/shared-todos-convergence.test.ts` — Seeded random devices edit, drag and replay offline changes; checks the Worker saves only what each person changed.
- `apps/web/src/worker/shared-todos.test.ts` — Regression tests for shared todos.
- `apps/web/src/worker/todo-document.ts` — Transactional storage for the private workspace document.

## Documentation

- `docs/AGENTS.md` — Scoped coding-agent instructions for docs.
- `docs/AGENT_COORDINATION.md` — Cross-chat agent coordination rules, live GitHub evidence hierarchy, PR handoffs and truthful completion status.
- `docs/AI_DEBUGGING_RUNBOOK.md` — Symptom-to-owner diagnosis and safe regression troubleshooting playbooks.
- `docs/AI_HANDOFF.md` — First read for a new AI session: guardrails and where each feature lives.
- `docs/CURRENT_PRODUCT_CONTRACT.md` — How every screen behaves now.
- `docs/DECISIONS.md` — Dated product decision log (why LifeOS works as it does); current behavior stays in CURRENT_PRODUCT_CONTRACT.md.
- `docs/DESIGN_SYSTEM.md` — Rules, tokens, parts and verification steps for the one stylesheet, `lifeos.css`.
- `docs/DOCUMENTATION_MAINTENANCE.md` — How to keep the docs and file index current.
- `docs/FILE_INDEX.md` — This inventory of every tracked file.
- `docs/GYM.md` — Illustrated guide to planning, logging and correcting workouts in Simple Gym.
- `docs/GYM_RESEARCH.md` — Gym feature comparison, sources and product decisions for training tools.
- `docs/NEXT_STEPS.md` — Ordered list of what to do next: steps, owning files and a finish line for each.
- `docs/ORCA.md` — Tide, the shared suite orca: files, design rules, moment counting, styling and how to extend it.
- `docs/PROFILE_LOCK.md` — Lock with Face ID: threat model, how it works, moving addresses and the owner reset.
- `docs/RUNTIME_DATA_FLOW.md` — How data moves between screens, device storage, the Worker and outside feeds.
- `docs/STATE_COMPATIBILITY.md` — Workspace/profile identity, optimistic queues, migration and Durable Object safety invariants.
- `docs/UI_ARCHITECTURE.md` — Where each part of the screen lives: shell tree, navigation events, feature owners, tests.
- `docs/VALIDATION_AND_RELEASE.md` — Verification, automatic CI, Cloudflare release, stale-client, and completion-report guidance.
- `docs/archive/APPLE_LIQUID_GLASS.md` — Archived: superseded early Liquid Glass notes; current rules are in docs/LIQUID_GLASS.md.
- `docs/archive/README.md` — Explains that docs/archive holds superseded contracts and research, not instructions.
- `docs/archive/UPCOMING_UI_RESEARCH_V2.md` — Archived: Upcoming UI research and audit (background only).
- `docs/archive/mobile-first-ui.md` — Archived: superseded October mobile-first UI contract (background only).
- `docs/archive/mobile-visual-audit.md` — Archived: mobile visual audit (background only).
- `docs/archive/pwa-research.md` — Research on what an installed iPhone web app can do, ranked for Pod, including the One Ocean design.
- `docs/archive/upcoming-ui-product-contract.md` — Archived: superseded Upcoming contract; folded into CURRENT_PRODUCT_CONTRACT.md.
- `docs/archive/upcoming-ui-research-sources.md` — Archived: sources for Upcoming UI research (background only).
- `docs/archive/upcoming-ui-research.md` — Archived: Upcoming UI research (background only).
- `docs/gym/bench.png` — Gym guide screenshot of the built-in Smith Bench Press exercise guide.
- `docs/gym/recap.png` — Gym guide screenshot showing the session recap and next targets.
- `docs/gym/workout.png` — Gym guide screenshot showing logged and pending sets in the workout list.

## packages/AGENTS.md

- `packages/AGENTS.md` — Scoped coding-agent instructions for packages.

## packages/commands

- `packages/commands/package.json` — package configuration or tooling metadata.
- `packages/commands/src/index.ts` — Typed commands, proposals, mutations and serialized contracts.
- `packages/commands/tsconfig.json` — tsconfig configuration or tooling metadata.

## packages/core

- `packages/core/package.json` — package configuration or tooling metadata.
- `packages/core/src/index.test.ts` — Regression tests for index.
- `packages/core/src/index.ts` — Shared domain entities and persistence contracts.
- `packages/core/tsconfig.json` — tsconfig configuration or tooling metadata.

## packages/scheduler

- `packages/scheduler/package.json` — package configuration or tooling metadata.
- `packages/scheduler/src/adaptive-routine-policy.test.ts` — Regression tests for adaptive routine policy.
- `packages/scheduler/src/adaptive-routine-policy.ts` — Shared package file: adaptive routine policy.
- `packages/scheduler/src/index.test.ts` — Regression tests for index.
- `packages/scheduler/src/index.ts` — Deterministic schedule planning engine.
- `packages/scheduler/src/recurring-overlap-regression.test.ts` — Regression tests for recurring overlap regression.
- `packages/scheduler/tsconfig.json` — tsconfig configuration or tooling metadata.

## Developer tooling

- `scripts/CANVAS_BRIDGE.md` — Instructions for pairing and running the local Canvas bridge.
- `scripts/agent-status.mjs` — Read-only local and authenticated GitHub status snapshot for cross-agent work, PRs and CI/Cloudflare checks.
- `scripts/agent-status.test.mjs` — Node regression tests for status classification, CLI JSON and non-claims about deployed device revisions.
- `scripts/canvas-bridge-plan.mjs` — Reconcile Canvas assignment states with bridge-owned calendar entries.
- `scripts/canvas-bridge-plan.test.mjs` — Test filtering, deduplication and assignment reconciliation.
- `scripts/canvas-bridge.mjs` — Read the local Canvas MCP session and apply scoped LifeOS changes.
- `scripts/canvas-bridge.test.mjs` — Test sync request sequencing and failure handling.
- `scripts/check-live-feeds.mjs` — On-demand smoke check (`npm run check:feeds`) validating live UTD hours, parking, dining, and events responses against Pod's parsers.
- `scripts/install-canvas-bridge.ps1` — Pair a local Windows sync task with an encrypted workspace key.
- `scripts/run-canvas-bridge.ps1` — Run the local Canvas sync task with the paired workspace.
- `scripts/tide-usdz.py` — Turns `tide-v1.glb` into an animated USDZ (needs usd-core, numpy, pillow and matplotlib).
- `scripts/update-file-index.mjs` — Update index of all source/config/test/assets and preserve authored descriptions; --check validates staleness.
- `scripts/update-file-index.test.mjs` — Node built-in test fixture suite for tracked-file index correctness, placeholder failure and stable regeneration.

