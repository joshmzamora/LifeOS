# Retired notification implementation — compatibility only

LifeOS push notifications, chore alert prompts, reminder scheduling, user-visible notification action handoff and automatic briefings were retired on 2026-10-14. Legacy files in this directory may remain for persisted state/schema compatibility and old tests. **Do not wire them into active UI, enable alarms, ask for permissions or register push handlers.** Before deleting legacy code, trace migration and worker dependencies and explicitly preserve stored data. See `docs/AI_HANDOFF.md`.
