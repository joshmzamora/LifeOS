import type { EntityType, Event, LifeOSSnapshot, Routine, Task } from "@lifeos/core";
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import { DurableObject } from "cloudflare:workers";
import {
  prepareEntityDelete,
  prepareEntitySave,
  type InvalidatedEntityUpdate,
} from "../server/entity-mutation-invalidation";
import {
  handleApplyPlanRequest,
  type AppliedEntityUpdate,
  type AppliedPlanRecord,
  type PlanApplicationStore,
} from "../server/plan-application";
import { handlePlanningRequest } from "../server/planning";

interface EntityRow extends Record<string, SqlStorageValue> {
  entity_type: EntityType;
  payload: string;
}

interface SystemStateRow extends Record<string, SqlStorageValue> {
  payload: string;
}

interface SchedulerSystemState {
  appliedPlans: Record<string, AppliedPlanRecord>;
}

interface SaveRequest {
  entityType: EntityType;
  entity: Event | Task | Routine;
}

interface DeleteRequest {
  entityType: EntityType;
  id: string;
}

const ENTITY_TYPES: EntityType[] = ["event", "task", "routine"];

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function isEntityType(value: unknown): value is EntityType {
  return typeof value === "string" && ENTITY_TYPES.includes(value as EntityType);
}

function isEntity(value: unknown): value is Event | Task | Routine {
  if (!value || typeof value !== "object") return false;
  const entity = value as Record<string, unknown>;
  return (
    typeof entity.id === "string" &&
    typeof entity.title === "string" &&
    typeof entity.createdAt === "string" &&
    typeof entity.updatedAt === "string" &&
    typeof entity.schedulingType === "string"
  );
}

export class LifeOSUser extends DurableObject<CloudflareEnv> implements PlanApplicationStore {
  constructor(state: DurableObjectState, env: CloudflareEnv) {
    super(state, env);

    state.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS entities (
        entity_type TEXT NOT NULL CHECK (entity_type IN ('event', 'task', 'routine')),
        id TEXT NOT NULL,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (entity_type, id)
      );

      CREATE TABLE IF NOT EXISTS system_state (
        namespace TEXT PRIMARY KEY CHECK (namespace IN ('scheduler', 'reminders', 'realtime')),
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_history (
        id TEXT PRIMARY KEY,
        occurred_at TEXT NOT NULL,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        entity_type TEXT,
        entity_id TEXT,
        payload TEXT
      );

      CREATE TABLE IF NOT EXISTS metadata (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      INSERT OR IGNORE INTO metadata (key, value) VALUES ('schema_version', '1');
    `);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/snapshot") {
      return json(this.getSnapshot());
    }

    if (request.method === "POST" && url.pathname === "/plan") {
      return handlePlanningRequest(request, () => this.getSnapshot());
    }

    if (request.method === "POST" && url.pathname === "/plan/apply") {
      return handleApplyPlanRequest(request, this);
    }

    if (request.method === "PUT" && url.pathname === "/entity") {
      return this.saveEntity((await request.json()) as SaveRequest);
    }

    if (request.method === "DELETE" && url.pathname === "/entity") {
      return this.deleteEntity((await request.json()) as DeleteRequest);
    }

    return json({ error: "Not found" }, 404);
  }

  getSnapshot(): LifeOSSnapshot {
    const snapshot: LifeOSSnapshot = {
      ...EMPTY_SNAPSHOT,
      events: [],
      tasks: [],
      routines: [],
    };
    const rows = this.ctx.storage.sql.exec<EntityRow>(
      "SELECT entity_type, payload FROM entities ORDER BY updated_at ASC",
    );

    for (const row of rows) {
      if (row.entity_type === "event") snapshot.events.push(JSON.parse(row.payload) as Event);
      if (row.entity_type === "task") snapshot.tasks.push(JSON.parse(row.payload) as Task);
      if (row.entity_type === "routine") snapshot.routines.push(JSON.parse(row.payload) as Routine);
    }

    return snapshot;
  }

  getAppliedPlan(inputFingerprint: string): AppliedPlanRecord | undefined {
    return this.getSchedulerState().appliedPlans[inputFingerprint];
  }

  commitAppliedPlan(record: AppliedPlanRecord, entityUpdates: AppliedEntityUpdate[]): void {
    this.ctx.storage.transactionSync(() => {
      const currentState = this.getSchedulerState();
      const nextState: SchedulerSystemState = {
        ...currentState,
        appliedPlans: {
          ...currentState.appliedPlans,
          [record.inputFingerprint]: record,
        },
      };

      for (const update of entityUpdates) {
        this.upsertEntity(update.entityType, update.entity);
      }

      this.ctx.storage.sql.exec(
        `INSERT INTO audit_history
         (id, occurred_at, actor, action, entity_type, entity_id, payload)
         VALUES (?, ?, 'user', 'apply_plan', NULL, NULL, ?)`,
        crypto.randomUUID(),
        record.appliedAt,
        JSON.stringify(record),
      );

      this.ctx.storage.sql.exec(
        `INSERT INTO system_state (namespace, payload, updated_at)
         VALUES ('scheduler', ?, ?)
         ON CONFLICT (namespace) DO UPDATE SET
           payload = excluded.payload,
           updated_at = excluded.updated_at`,
        JSON.stringify(nextState),
        record.appliedAt,
      );
    });
  }

  private getSchedulerState(): SchedulerSystemState {
    const rows = this.ctx.storage.sql.exec<SystemStateRow>(
      "SELECT payload FROM system_state WHERE namespace = 'scheduler' LIMIT 1",
    );
    for (const row of rows) {
      try {
        const parsed = JSON.parse(row.payload) as Partial<SchedulerSystemState>;
        return { appliedPlans: parsed.appliedPlans ?? {} };
      } catch {
        return { appliedPlans: {} };
      }
    }
    return { appliedPlans: {} };
  }

  private upsertEntity(
    entityType: "event" | "task" | "routine",
    entity: Event | Task | Routine,
  ): void {
    this.ctx.storage.sql.exec(
      `INSERT INTO entities (entity_type, id, payload, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (entity_type, id) DO UPDATE SET
         payload = excluded.payload,
         updated_at = excluded.updated_at`,
      entityType,
      entity.id,
      JSON.stringify(entity),
      entity.updatedAt,
    );
  }

  private writeInvalidatedEntities(updates: InvalidatedEntityUpdate[]): void {
    for (const update of updates) {
      this.upsertEntity(update.entityType, update.entity);
    }
  }

  private saveEntity(body: SaveRequest): Response {
    if (!isEntityType(body.entityType) || !isEntity(body.entity)) {
      return json({ error: "Invalid LifeOS entity" }, 400);
    }

    const occurredAt = new Date().toISOString();
    const prepared = prepareEntitySave(
      this.getSnapshot(),
      body.entityType,
      body.entity,
      occurredAt,
    );
    const payload = JSON.stringify(prepared.entity);

    this.ctx.storage.transactionSync(() => {
      this.writeInvalidatedEntities(prepared.invalidated);
      this.upsertEntity(body.entityType, prepared.entity);
      this.ctx.storage.sql.exec(
        `INSERT INTO audit_history
         (id, occurred_at, actor, action, entity_type, entity_id, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        crypto.randomUUID(),
        occurredAt,
        prepared.entity.source?.kind ?? "user",
        "save",
        body.entityType,
        prepared.entity.id,
        payload,
      );
    });

    return new Response(null, { status: 204 });
  }

  private deleteEntity(body: DeleteRequest): Response {
    if (!isEntityType(body.entityType) || typeof body.id !== "string") {
      return json({ error: "Invalid entity reference" }, 400);
    }

    const occurredAt = new Date().toISOString();
    const invalidated = prepareEntityDelete(
      this.getSnapshot(),
      body.entityType,
      body.id,
      occurredAt,
    );

    this.ctx.storage.transactionSync(() => {
      this.writeInvalidatedEntities(invalidated);
      this.ctx.storage.sql.exec(
        "DELETE FROM entities WHERE entity_type = ? AND id = ?",
        body.entityType,
        body.id,
      );
      this.ctx.storage.sql.exec(
        `INSERT INTO audit_history
         (id, occurred_at, actor, action, entity_type, entity_id, payload)
         VALUES (?, ?, 'user', 'delete', ?, ?, NULL)`,
        crypto.randomUUID(),
        occurredAt,
        body.entityType,
        body.id,
      );
    });

    return new Response(null, { status: 204 });
  }
}
