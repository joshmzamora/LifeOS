import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { CURRENT_STORAGE_SCHEMA_VERSION, ensureLifeOSSchema, type SqlCursorLike, type SqlExecutorLike } from "../schema";

type SqlValue = string | number | null | ArrayBuffer | ArrayBufferView;

function cursor<T>(rows: T[]): SqlCursorLike<T> {
  return { toArray: () => rows, one: () => {
    if (rows.length !== 1) throw new Error(`Expected one row, received ${rows.length}`);
    return rows[0]!;
  } };
}

class NodeSqlExecutor implements SqlExecutorLike {
  constructor(private readonly database: DatabaseSync) {}
  exec<T extends Record<string, SqlValue>>(query: string, ...bindings: SqlValue[]): SqlCursorLike<T> {
    if (bindings.length === 0) {
      if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) return cursor(this.database.prepare(query).all() as T[]);
      this.database.exec(query);
      return cursor<T>([]);
    }
    const statement = this.database.prepare(query);
    const params = bindings as Array<string | number | null | Uint8Array>;
    if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) return cursor(statement.all(...params) as T[]);
    statement.run(...params);
    return cursor<T>([]);
  }
}

describe("LifeOS schema v5 attention persistence", () => {
  it("creates all attention, subscription, dispatch and delivery tables with indexes idempotently", () => {
    const database = new DatabaseSync(":memory:");
    const sql = new NodeSqlExecutor(database);
    ensureLifeOSSchema(sql);

    const names = database.prepare("SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all() as Array<{ type: string; name: string }>;
    const tables = names.filter((row) => row.type === "table").map((row) => row.name);
    const indexes = names.filter((row) => row.type === "index").map((row) => row.name);
    expect(tables).toEqual(expect.arrayContaining([
      "attention_items",
      "push_subscriptions",
      "push_dispatches",
      "push_deliveries",
    ]));
    expect(indexes).toEqual(expect.arrayContaining([
      "attention_status_severity_idx",
      "push_subscriptions_active_idx",
      "push_dispatches_due_idx",
      "push_deliveries_dispatch_idx",
    ]));
    expect(database.prepare("SELECT value FROM metadata WHERE key = 'schema_version'").get()).toEqual({ value: "5" });
    expect(CURRENT_STORAGE_SCHEMA_VERSION).toBe(5);

    const before = database.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all();
    ensureLifeOSSchema(sql);
    const after = database.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all();
    expect(after).toEqual(before);
    database.close();
  });
});
