import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  CURRENT_STORAGE_SCHEMA_VERSION,
  ensureLifeOSSchema,
  type SqlCursorLike,
  type SqlExecutorLike,
} from "./schema";

type SqlValue = string | number | null | ArrayBuffer | ArrayBufferView;

class NodeSqlExecutor implements SqlExecutorLike {
  constructor(private readonly database: DatabaseSync) {}

  exec<T extends Record<string, SqlValue>>(query: string, ...bindings: SqlValue[]): SqlCursorLike<T> {
    if (bindings.length === 0) {
      if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) {
        return cursor(this.database.prepare(query).all() as T[]);
      }
      this.database.exec(query);
      return cursor<T>([]);
    }
    const statement = this.database.prepare(query);
    const parameters = bindings as Array<string | number | null | Uint8Array>;
    if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) {
      return cursor(statement.all(...parameters) as T[]);
    }
    statement.run(...parameters);
    return cursor<T>([]);
  }
}

function cursor<T>(rows: T[]): SqlCursorLike<T> {
  return {
    toArray: () => rows,
    one: () => {
      if (rows.length !== 1) throw new Error(`Expected one row, received ${rows.length}`);
      return rows[0]!;
    },
  };
}

function createV4Database(): DatabaseSync {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE entities (
      entity_type TEXT NOT NULL,
      id TEXT NOT NULL,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (entity_type, id)
    );
    CREATE TABLE system_state (
      namespace TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE audit_history (
      id TEXT PRIMARY KEY,
      occurred_at TEXT NOT NULL,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT,
      entity_id TEXT,
      payload TEXT
    );
    CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO metadata (key, value) VALUES ('schema_version', '4');
    INSERT INTO entities (entity_type, id, payload, updated_at)
      VALUES ('task', 'existing-task', '{"id":"existing-task"}', '2026-08-09T12:00:00.000Z');
  `);
  return database;
}

function names(database: DatabaseSync, type: "table" | "index"): string[] {
  return (database.prepare("SELECT name FROM sqlite_master WHERE type = ? ORDER BY name").all(type) as Array<{ name: string }>).map((row) => row.name);
}

describe("LifeOS storage schema v5 attention migration", () => {
  it("adds attention/push persistence without changing existing v4 rows", () => {
    const database = createV4Database();
    const sql = new NodeSqlExecutor(database);
    const before = database.prepare("SELECT * FROM entities ORDER BY entity_type, id").all();

    ensureLifeOSSchema(sql);

    expect(CURRENT_STORAGE_SCHEMA_VERSION).toBe(5);
    expect(database.prepare("SELECT value FROM metadata WHERE key = 'schema_version'").get()).toEqual({ value: "5" });
    expect(database.prepare("SELECT * FROM entities ORDER BY entity_type, id").all()).toEqual(before);
    expect(names(database, "table")).toEqual(expect.arrayContaining([
      "attention_items",
      "push_subscriptions",
      "push_dispatches",
      "push_deliveries",
    ]));
    expect(names(database, "index")).toEqual(expect.arrayContaining([
      "attention_items_status_severity_idx",
      "attention_items_subject_idx",
      "attention_items_transition_idx",
      "push_subscriptions_active_idx",
      "push_dispatches_due_idx",
      "push_dispatches_attention_idx",
      "push_deliveries_dispatch_idx",
    ]));
    database.close();
  });

  it("is idempotent after schema v5 is established", () => {
    const database = createV4Database();
    const sql = new NodeSqlExecutor(database);
    ensureLifeOSSchema(sql);
    const first = database.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all();
    ensureLifeOSSchema(sql);
    expect(database.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all()).toEqual(first);
    expect(database.prepare("SELECT value FROM metadata WHERE key = 'schema_version'").get()).toEqual({ value: "5" });
    database.close();
  });
});
