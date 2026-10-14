# UT Dallas integration boundaries

LifeOS treats UT Dallas as an opt-in external campus source.

- The master UT Dallas integration is off by default.
- Opting in turns on every public UT Dallas source at once; each public source can still be disabled independently afterward.
- When enabled, UT Dallas gets its own navigation tab on desktop, iPhone and iPad instead of adding a large campus surface to Today.
- The UTD tab owns campus discovery, Dining information, official campus tools, student portals and per-source controls.
- External campus events remain candidates until the user explicitly selects **Add to LifeOS**.
- Only after that action does the event become a fixed LifeOS calendar commitment and affect deterministic planning.
- Dining is informational only and never creates calendar commitments. It is the default UTD tab and fetches the menu independently of campus/open-status feeds. Cached menu for the *same day* is shown immediately while revalidating (normal 30-minute freshness; up to 24-hour same-day stale display).
- Comet Calendar is read through Localist's public read-only API and normalized before reaching the client.
- Comet Calendar and UTD Dining Services are fetched independently so one upstream failure cannot take down the rest of the campus hub.
- Public-source failures degrade to neutral unavailable states with official-source shortcuts rather than exposing upstream HTTP failures as broken LifeOS UI.
- External event command IDs are deterministic from the Localist event/instance ID, preventing duplicate LifeOS IDs on repeated imports.
- NetID-only systems are never scraped and LifeOS never asks for a NetID password. They remain official portal links until a supported authorization/API path exists.
- Public reference systems can be selected as campus tools without granting them schedule authority.
