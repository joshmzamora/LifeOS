# Shared packages scope

Follow root `AGENTS.md`. `core` owns stable domain types/schemas; `commands` owns serialized command/proposal contracts; `scheduler` owns deterministic algorithms and invariants. These cross-cutting packages must not import UI, browser DOM or Next.js components. Changes may affect Worker migrations and client persistence: audit consumer code, test serialization/backward compatibility, and update `docs/RUNTIME_DATA_FLOW.md` and `docs/FILE_INDEX.md` as needed.
