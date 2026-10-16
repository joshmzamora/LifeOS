import { LifeOSUserWithNotes } from "./lifeos-user-with-notes";

export const PERSONAL_STATE_NAMESPACES = ["gym", "academics", "preferences", "todos", "trackers", "upcoming"] as const;
export type PersonalStateNamespace = typeof PERSONAL_STATE_NAMESPACES[number];

interface PersonalStateRow extends Record<string, SqlStorageValue> {
  namespace: string;
  payload: string;
  revision: number;
  updated_at: string;
}

interface PersonalStateWrite {
  baseRevision: number | null;
  payload: unknown;
}

const MAX_PERSONAL_STATE_BYTES: Record<PersonalStateNamespace, number> = {
  gym: 4_000_000,
  academics: 2_000_000,
  preferences: 100_000,
  todos: 1_000_000,
  trackers: 2_000_000,
  upcoming: 100_000,
};

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function namespaceFromPath(pathname: string): PersonalStateNamespace | null {
  const match = /^\/personal-state\/([^/]+)$/.exec(pathname);
  if (!match) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  return PERSONAL_STATE_NAMESPACES.includes(decoded as PersonalStateNamespace)
    ? decoded as PersonalStateNamespace
    : null;
}

function parseWrite(text: string): PersonalStateWrite | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const baseRevision = record.baseRevision;
  if (baseRevision !== null && (!Number.isSafeInteger(baseRevision) || Number(baseRevision) < 0)) return null;
  const payload = record.payload;
  if (payload === undefined) return null;
  return { baseRevision: baseRevision as number | null, payload };
}

export class LifeOSUserWithPersonalState extends LifeOSUserWithNotes {
  private readonly personalStateStorage: DurableObjectStorage;

  constructor(state: DurableObjectState, env: CloudflareEnv) {
    super(state, env);
    this.personalStateStorage = state.storage;
    state.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS personal_state (
        namespace TEXT PRIMARY KEY CHECK (namespace IN ('gym', 'academics', 'preferences')),
        payload TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        updated_at TEXT NOT NULL
      );
    `);
    state.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS simple_todo_state (
        namespace TEXT PRIMARY KEY CHECK (namespace = 'todos'),
        payload TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        updated_at TEXT NOT NULL
      );
    `);
    state.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS personal_state_v2 (
        namespace TEXT PRIMARY KEY CHECK (namespace IN ('trackers', 'upcoming')),
        payload TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        updated_at TEXT NOT NULL
      );
    `);
  }

  private tableFor(namespace: PersonalStateNamespace): "personal_state" | "simple_todo_state" | "personal_state_v2" {
    if (namespace === "todos") return "simple_todo_state";
    if (namespace === "trackers" || namespace === "upcoming") return "personal_state_v2";
    return "personal_state";
  }

  private readPersonalState(namespace: PersonalStateNamespace): PersonalStateRow | null {
    const table = this.tableFor(namespace);
    const rows = this.personalStateStorage.sql.exec<PersonalStateRow>(
      `SELECT namespace, payload, revision, updated_at FROM ${table} WHERE namespace = ? LIMIT 1`,
      namespace,
    );
    for (const row of rows) return row;
    return null;
  }

  private publicPersonalState(row: PersonalStateRow): unknown {
    let payload: unknown;
    try {
      payload = JSON.parse(row.payload);
    } catch {
      payload = null;
    }
    return {
      namespace: row.namespace,
      payload,
      revision: Number(row.revision),
      updatedAt: row.updated_at,
    };
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const namespace = namespaceFromPath(url.pathname);
    if (!namespace) return super.fetch(request);

    if (request.method === "GET") {
      const row = this.readPersonalState(namespace);
      return row ? json(this.publicPersonalState(row)) : json({ error: "State not found" }, 404);
    }

    if (request.method === "PUT") {
      const text = await request.text();
      if (new TextEncoder().encode(text).byteLength > MAX_PERSONAL_STATE_BYTES[namespace]) {
        return json({ error: "State is too large" }, 413);
      }
      const write = parseWrite(text);
      if (!write) return json({ error: "Invalid state payload" }, 400);
      const serialized = JSON.stringify(write.payload);
      if (new TextEncoder().encode(serialized).byteLength > MAX_PERSONAL_STATE_BYTES[namespace]) {
        return json({ error: "State is too large" }, 413);
      }

      const outcome = this.personalStateStorage.transactionSync(() => {
        const current = this.readPersonalState(namespace);
        const currentRevision = current ? Number(current.revision) : 0;
        const expectedRevision = write.baseRevision ?? 0;
        if (currentRevision !== expectedRevision) {
          return { conflict: current } as const;
        }

        const nextRevision = currentRevision + 1;
        const updatedAt = new Date().toISOString();
        const table = this.tableFor(namespace);
        this.personalStateStorage.sql.exec(
          `INSERT INTO ${table} (namespace, payload, revision, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT (namespace) DO UPDATE SET
             payload = excluded.payload,
             revision = excluded.revision,
             updated_at = excluded.updated_at`,
          namespace,
          serialized,
          nextRevision,
          updatedAt,
        );
        return {
          saved: {
            namespace,
            payload: write.payload,
            revision: nextRevision,
            updatedAt,
          },
        } as const;
      });

      if ("conflict" in outcome) {
        return json({
          error: "State changed on another device",
          current: outcome.conflict ? this.publicPersonalState(outcome.conflict) : null,
        }, 409);
      }
      return json(outcome.saved);
    }

    return json({ error: "Method not allowed" }, 405);
  }
}
