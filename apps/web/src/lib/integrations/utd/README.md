# UT Dallas integration boundaries

Pod uses public UT Dallas data for Dining, Gym, Campus hours and Events.

- **Dining** fetches menus independently of open status and campus hours. See [Dining refresh](#dining-refresh).
- **Hours** (`campus-status.ts`) parses McDermott Library, UREC (Activity Center, Rec Center West, Natatorium), and PS1/PS3/PS4 parking garages in `America/Chicago`. Published holiday/break dates override regular weekly hours, and a narrower dated entry (such as a single-day `Mon, Jan 4 | 10 a.m. – 8 p.m.`) beats a broader closure range listed above it (such as `Dec. 17 – Jan. 10th | Closed`). Ties break in favor of the later entry.
- **Events** (`localist.ts`, `clubs.ts`, `sidearm.ts`, `acm.ts`, `upcoming-sources.ts`) read public campus feeds alongside Dallas feeds; nothing auto-writes to a personal calendar. Users export explicitly to Apple or Google Calendar.
- Public-source failures degrade independently to neutral unavailable states with official-source links and retry actions, never erasing cached same-day data.
- NetID-only systems (eLearning/Canvas, Galaxy, CourseBook, Comet Card) remain official portal links and are never scraped.
- Never disguise the client to bypass provider blocking (for example, DineOnCampus returning HTTP 403 to non-browser clients).
- See [live campus checks](../../../../../../docs/VALIDATION_AND_RELEASE.md#interpreting-live-campus-checks) for what each probe covers.

## Dining refresh

Two caches can answer the same request. **Try again** asks Pod for the menu. It does not guarantee a new request to Dine On Campus.

| Layer | Reuse and failure behavior |
| --- | --- |
| Device (`client-view-cache.ts`) | Keyed by venue and Dallas date. Fresh for 30 minutes. A matching saved menu up to 24 hours old can appear during refresh. Reject malformed or mismatched dates. |
| Shared Worker ([dining-menu-store.ts](../../../worker/dining-menu-store.ts)) | Reuses a complete menu for two hours and an unposted one for 30 minutes. Concurrent requests for the same date share one fetch. After failures, retry delays increase from one to five to 15 minutes. A partial refresh cannot replace a complete saved menu. |

When the installed app resumes after midnight, check both **Today** and an explicitly selected future date. Never substitute another date’s dishes to fill an empty screen.
