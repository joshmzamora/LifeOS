import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { evaluateAttention, pushPolicyDecision } from "./attention";
import { ensureLifeOSSchema, type SqlCursorLike, type SqlExecutorLike } from "./schema";
import type { SchedulerStorage } from "./plan-orchestration";

type V=string|number|null|ArrayBuffer|ArrayBufferView;
class SQL implements SqlExecutorLike{constructor(private db:DatabaseSync){} exec<T extends Record<string,V>>(q:string,...b:V[]):SqlCursorLike<T>{if(!b.length){if(/^\s*(SELECT|WITH|PRAGMA)/i.test(q))return c(this.db.prepare(q).all() as T[]);this.db.exec(q);return c<T>([]);}const st=this.db.prepare(q),v=b as Array<string|number|null|Uint8Array>;if(/^\s*(SELECT|WITH|PRAGMA)/i.test(q))return c(st.all(...v) as T[]);st.run(...v);return c<T>([]);}}
function c<T>(r:T[]):SqlCursorLike<T>{return{toArray:()=>r,one:()=>r[0]!};}

describe("push opt-in",()=>{it("does not allow push by default",()=>{const db=new DatabaseSync(":memory:");const sql=new SQL(db);ensureLifeOSSchema(sql);const storage:SchedulerStorage={sql,transaction:<T>(f:()=>T)=>f()};sql.exec(`INSERT INTO entities(entity_type,id,payload,updated_at) VALUES('task','t',?,'2026-08-09T12:00:00.000Z')`,JSON.stringify({id:'t',title:'t',due:'2026-08-09T13:00:00.000Z',priority:'high',schedulingType:'flexible',completed:false,createdAt:'2026-08-09T12:00:00.000Z',updatedAt:'2026-08-09T12:00:00.000Z'}));const item=evaluateAttention(storage,'2026-08-09T12:00:00.000Z').items[0]!;expect(pushPolicyDecision(sql,item,'2026-08-09T12:00:00.000Z').reason).toBe('disabled');db.close();});});