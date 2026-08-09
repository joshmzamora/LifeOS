import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { nextUnifiedAlarmAt } from "./alarm-coordinator";
import { enqueuePlanningChange } from "./automatic-replanning";
import { ensureLifeOSSchema, type SqlCursorLike, type SqlExecutorLike } from "./schema";
import type { SchedulerStorage } from "./plan-orchestration";

type SqlValue = string | number | null | ArrayBuffer | ArrayBufferView;

class NodeSqlExecutor implements SqlExecutorLike {
  constructor(private readonly database: DatabaseSync) {}
  exec<T extends Record<string, SqlValue>>(query: string, ...bindings: SqlValue[]): SqlCursorLike<T> {
    if (bindings.length === 0) {
      if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) return cursor(this.database.prepare(query).all() as T[]);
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

describe("unified alarm coordination", () => {
  it("does not hot-loop a due planning alarm while execution is in progress", () => {
    const database = new DatabaseSync(":memory:");
    const sql = new NodeSqlExecutor(database);
    ensureLifeOSSchema(sql);
    const storage: SchedulerStorage = {
      sql,
      transaction<T>(callback: () => T): T {
        database.exec("BEGIN IMMEDIATE");
        try {
          const result = callback();
          database.exec("COMMIT");
          return result;
        } catch (error) {
          database.exec("ROLLBACK");
          throw error;
        }
      },
    };
    sql.exec(`INSERT INTO entities (entity_type,id,payload,updated_at) VALUES ('task','t1','{}','2026-08-09T12:00:00.000Z')`);
    sql.exec(`INSERT INTO plans (id,window_start,window_end,generated_at,scheduler_version,input_fingerprint,status)
      VALUES ('p1','2026-08-09T00:00:00.000Z','2026-08-10T00:00:00.000Z','2026-08-09T11:00:00.000Z','v1','fp','active')`);
    sql.exec(`INSERT INTO planned_blocks (id,plan_id,entity_type,entity_id,start_at,end_at,reason,state)
      VALUES ('b1','p1','task','t1','2026-08-09T12:00:00.000Z','2026-08-09T13:00:00.000Z',NULL,'planned')`);
    sql.exec(`INSERT INTO execution_history
      (id,entity_type,entity_id,planned_block_id,occurrence_key,started_at,ended_at,status,actual_minutes,metrics,recorded_at,source)
      VALUES ('e1','task','t1','b1','task:t1','2026-08-09T12:00:00.000Z',NULL,'started',NULL,NULL,'2026-08-09T12:00:00.000Z','user')`);
    enqueuePlanningChange(sql, { triggerCode: "task_changed" }, "2026-08-09T12:00:00.000Z", true);

    expect(nextUnifiedAlarmAt(storage, "2026-08-09T12:01:00.000Z")).toBeUndefined();
    database.close();
  });
});