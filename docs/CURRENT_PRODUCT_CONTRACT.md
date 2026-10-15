# Current product and UI contracts

Snapshot: 2026-10-14. This document describes current LifeOS behavior; see source and tests for exact implementation.

## Navigation

- Core destinations: `week` (Calendar), `todo`, `roommates`, `utd`, `more`; `upcoming` and `settings` are routed secondary views.
- `navigation.tsx` defines the nav IDs; `use-app-navigation.ts` is the URL/history owner; `lifeos-workspace-views.tsx` mounts retained screens using React Activity, lazy-loading secondary workspaces.
- In installed mobile mode, bottom tab bar remains visible unless an editor, keyboard, gym full-screen surface or other explicit takeover requires it to hide. Touch-safe, readable, no accidental horizontal overflow.
- Desktop has a sidebar and `N` shortcut for creation. The **global mobile floating + only exists in Calendar/Upcoming** and adds an event on the selected calendar day. No generic global + on other views.

## Calendar and Upcoming

- Deterministic scheduling; event/task detail changes must respect validation and proposal/apply flow where used.
- Avoid restoring retired Today, Plan Day, alternate Calendar UIs, Inbox or a hidden DOM relay.
- Calendar retains week/date state and supports direct event creation; Upcoming is discovery, not automatic calendar mutation. Adding an external event requires user action.
- Date handling needs IANA timezone/DST awareness; test transitions, all-day and week boundaries.

## Mobile To Do: document, not dashboard

- Flat horizontal menu of **buttons**, including All, Personal, class/list entries and Completed; **no dropdown navigation**.
- One shared add-task field without a redundant destination dropdown on desktop or mobile. Choose lists from their headings or the phone's flat menu. Enter submits, Shift+Enter multiline; errors retain unsaved input. List switching preserves separate unsent drafts.
- Tasks appear as plain editable checklists with minimal chrome. Tap text to rename; checkbox toggles completion; secondary options open task details.
- Completed is a menu destination on mobile, not an expandable dropdown; desktop continues to support advanced toolbar and completed disclosure.
- Existing list markers, task ordering, profile-scoped storage and offline queue must survive UI changes. Do not convert unknown task markers to Personal. Live To Do uses WebSocket updates plus a bounded 60-second HTTP reconciliation while visible, so missed messages eventually recover within the same workspace; different workspace IDs are intentionally isolated.

- Settings supports a **one-time private sync link without login**: share from the source device, open on another device of the same profile and confirm **Merge and connect** once to import non-conflicting tasks and attach it to the same Cloudflare To Do workspace. For installed iOS PWAs that open links in Safari instead of app storage, use **Connect from clipboard** inside the installed LifeOS app. After pairing, changes live-sync and periodically reconcile automatically. Conflicting task IDs, unsent offline edits, and incomplete legacy imports block attachment rather than overwriting data. **Only To Do is linked**; Calendar and routine workspaces stay separate. Return to original list remains available. Anyone with the capability link may access that task workspace: never post or log it publicly.

## UTD

- UTD tabs: Gym, Hours, **Dining default**. Tabs retain state/scroll. Do not preload unrelated Gym for Dining.
- Dining Hall West menu is queried independently of open-status and campus-status fetches; a status failure must not erase cached dishes.
- Cache is keyed by **location and day**. Display same-day saved menu immediately (stale up to 24 hours), fetch fresh results behind it; 30 minutes remains normal freshness. Switching dates never paints dishes from another date.
- Prefer actual meal stations before condiments, compact rows and readable period/filter controls. Keep the official menu link as fallback.
- External UTD data are informational and can fail independently. NetID-only tools remain links, not scraped authenticated data.

## Mobile PWA startup and offline

- Service worker handles shell/static caching and offline fallback; it must not register push-delivery listeners.
- Startup overlay is visible in installed mobile/tablet standalone mode, not regular desktop/browser. It resolves when navigation and cached/live workspace are ready; 7-second fail-open timeout ensures it cannot block the app indefinitely.
- No fabricated loading delay or full-screen animation on each internal tab navigation. Support reduced motion and both themes.
- Do not request notification permission, show push reminders, or resurrect notification actions. Legacy data/schemas may remain for compatibility only.

## Design quality checks for every UI PR

Check 320/375/390/430px portrait, phone landscape, tablet, desktop; light/dark; browser vs installed PWA; safe areas; keyboard open; navigation away/back; long content; empty/error/offline states. On device, verify actual iOS PWA behavior if available; Chromium viewport emulation is not proof of Safari correctness. Make controls obvious, avoid giant empty panels, nested cards, decorative badges, and repeated headings.

## Validation and delivery

`npm run lint`, `npm run typecheck`, `npm test`, `npm run build:worker` are available. Running them or deployment is a separate action from editing documentation. GitHub Actions CI is manual-only, but Cloudflare Workers Builds independently auto-builds/deploys successful production `main` pushes. Never say a test was run simply because it was added. **Do not manually trigger a deployment** without an explicit instruction; verify Cloudflare's check before claiming the live site is updated.
