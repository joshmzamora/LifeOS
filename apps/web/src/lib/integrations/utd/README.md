# UT Dallas integration boundaries

LifeOS treats UT Dallas as an opt-in external campus source.

- The master UT Dallas integration is off by default.
- Opting in turns on every public UT Dallas source at once; each public source can still be disabled independently afterward.
- External campus events remain candidates until the user explicitly selects **Add to LifeOS**.
- Only after that action does the event become a fixed LifeOS calendar commitment and affect deterministic planning.
- Dining is informational only and never creates calendar commitments.
- Comet Calendar is read through Localist's public read-only API and normalized before reaching the client.
- UTD Dining Services is fetched independently so a dining-source failure cannot take down campus events or the rest of the campus hub.
- Dining upstream failures degrade to a neutral unavailable state with an official-source shortcut rather than exposing upstream HTTP errors as a broken LifeOS surface.
- External event command IDs are deterministic from the Localist event/instance ID, preventing duplicate LifeOS IDs on repeated imports.
- NetID-only systems are never scraped and LifeOS never asks for a NetID password. They remain official portal links until a supported authorization/API path exists.
- Public reference systems can be selected as campus shortcuts without granting them schedule authority.
