# UT Dallas integration boundaries

Pod reads public UT Dallas feeds directly on the Dining, Gym, Campus hours, and Events screens.

- **Dining** (`dining.ts`, `dining-menu.ts`) is informational only and fetches menus independently of open-status and campus-status feeds. Cached menus for the *same day* paint immediately while revalidating (normal 30-minute freshness; up to 24-hour same-day stale display). Mismatched-day or malformed responses are rejected before painting or overwriting cache.
- **Hours** (`campus-status.ts`) parses McDermott Library, UREC (Activity Center, Rec Center West, Natatorium), and PS1/PS3/PS4 parking garages in `America/Chicago`. Published holiday/break dates override regular weekly hours, and a narrower dated entry (such as a single-day `Mon, Jan 4 | 10 a.m. – 8 p.m.`) beats a broader closure range listed above it (such as `Dec. 17 – Jan. 10th | Closed`). Ties break in favor of the later entry.
- **Events** (`localist.ts`, `clubs.ts`, `sidearm.ts`, `acm.ts`, `upcoming-sources.ts`) read public campus feeds alongside Dallas feeds; nothing auto-writes to a personal calendar. Users export explicitly to Apple or Google Calendar.
- Public-source failures degrade independently to neutral unavailable states with official-source links and retry actions, never erasing cached same-day data.
- NetID-only systems (eLearning/Canvas, Galaxy, CourseBook, Comet Card) remain official portal links and are never scraped.
- Never disguise the client to bypass provider blocking (for example, DineOnCampus returning HTTP 403 to non-browser clients).
- Run `npm run check:feeds` from the repository root on demand to smoke-check live UTD endpoints against these parsers; the browser suite stays fixture-backed.
