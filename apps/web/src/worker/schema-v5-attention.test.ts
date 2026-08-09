import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { CURRENT_STORAGE_SCHEMA_VERSION, ensureLifeOSSchema, type SqlCursorLike, type SqlExecutorLike } from "./schema";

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
    const values = bindings as Array<string | number | null | Uint8Array>;
    if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) return cursor(statement.all(...values) as T[]);
    statement.run(...values);
    return cursor<T>([]);
  }
}

function cursor<T>(values: T[]): SqlCursorLike<T> {
  return {
    toArray: () => values,
    one: () => {
      if (values.length !== 1) throw new Error(`Expected one row, got ${values.length}`);
      return values[0]!;
    },
  };
}

describe("LifeOS storage schema v5", () => {
  it("creates attention and push persistence idempotently", () => {
    const database = new DatabaseSync(":memory:");
    const sql = new NodeSqlExecutor(database);
    ensureLifeOSSchema(sql);
    ensureLifeOSSchema(sql);

    expect(database.prepare("SELECT value FROM metadata WHERE key='schema_version'").get()).toEqual({
      value: String(CURRENT_STORAGE_SCHEMA_VERSION),
    });
    expect(CURRENT_STORAGE_SCHEMA_VERSION).toBe(5);

    const tables = (database.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map((row) => row.name);
    for (const name of ["attention_items", "push_subscriptions", "push_dispatches", "push_deliveries"]) {
      expect(tables).toContain(name);
    }

    const indexes = (database.prepare("SELECT name FROM sqlite_master WHERE type='index'").all() as Array<{ name: string }>).map((row) => row.name);
    for (const name of [
      "attention_items_status_severity_idx",
      "push_subscriptions_active_idx",
      "push_dispatches_due_idx",
      "push_deliveries_dispatch_idx",
    ]) {
      expect(indexes).toContain(name);
    }
    database.close();
  });
});