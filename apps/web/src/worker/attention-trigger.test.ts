import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { enqueueAttentionEvaluation, readAttentionControl } from "./attention";
import { ensureLifeOSSchema, type SqlCursorLike, type SqlExecutorLike } from "./schema";

type SqlValue = string | number | null | ArrayBuffer | ArrayBufferView;
class SQL implements SqlExecutorLike {
  constructor(private readonly db: DatabaseSync) {}
  exec<T extends Record<string, SqlValue>>(query: string, ...bindings: SqlValue[]): SqlCursorLike<T> {
    if (!bindings.length) {
      if (/^\s*(SELECT|WITH|PRAGMA)/i.test(query)) return cursor(this.db.prepare(query).all() as T[]);
      this.db.exec(query); return cursor<T>([]);
    }
    const stmt=this.db.prepare(query); const values=bindings as Array<string|number|null|Uint8Array>;
    if (/^\s*(SELECT|WITH|PRAGMA)/i.test(query)) return cursor(stmt.all(...values) as T[]);
    stmt.run(...values); return cursor<T>([]);
  }
}
function cursor<T>(rows:T[]):SqlCursorLike<T>{return{toArray:()=>rows,one:()=>rows[0]!};}

describe("attention evaluation trigger",()=>{
  it("coalesces trigger codes while maintaining a monotonic state version",()=>{
    const db=new DatabaseSync(":memory:"); const sql=new SQL(db); ensureLifeOSSchema(sql);
    enqueueAttentionEvaluation(sql,"task_changed","2026-08-09T12:00:00.000Z");
    enqueueAttentionEvaluation(sql,"event_changed","2026-08-09T12:00:01.000Z");
    const state=readAttentionControl(sql);
    expect(state.attentionStateVersion).toBe(2);
    expect(state.triggerCodes).toEqual(["event_changed","task_changed"]);
    expect(state.notBefore).toBe("2026-08-09T12:00:02.000Z");
    db.close();
  });
});