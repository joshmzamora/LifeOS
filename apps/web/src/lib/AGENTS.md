# Client and domain support modules

Follow root `AGENTS.md`. This tree contains hooks, pure transformations, persistence, integrations and date/planning helpers. Keep pure helpers testable, and avoid browser storage/window access during React render or server-side module initialization. Preserve profile/workspace scoping, offline/optimistic edits, date/time-zone boundaries and API source validation. UI presentation stays in `components/`; authoritative persistence stays in Worker. Read the nearest topic `AGENTS.md` and `docs/RUNTIME_DATA_FLOW.md` before changing storage or network behavior.
