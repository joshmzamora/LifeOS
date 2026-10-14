# Server logic scope

Follow root `AGENTS.md` and `docs/RUNTIME_DATA_FLOW.md`. Maintain deterministic plan/proposal/application boundaries, exact revision checking and validated commands. Route forwarders must preserve workspace/profile scope; never bypass server authorization or change payload format as a UI shortcut. Test edge conditions for timezone, deadline pacing, routine transitions, retry/idempotency and stale proposals. Do not add hidden network side effects to pure scheduling functions.
