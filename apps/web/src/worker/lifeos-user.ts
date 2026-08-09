import type { EntityType, Event, LifeOSSnapshot, Routine, Task } from "@lifeos/core";
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import {
  DEFAULT_SCHEDULER_RULES,
  deterministicScheduler,
  type SchedulePlan,
  type SchedulerRules,
  type SchedulerWindow,
} from "@lifeos/scheduler";
import { DurableObject } from "cloudflare:workers";
import {
  completeEntityExecution,
  completedOnLocalDate,
  isExecutionActive,
  startEntityExecution,
  type ExecutableEntity,
  type ExecutableEntityType,
} from "@/lib/execution";

interface EntityRow extends Record<string, SqlStorageValue> {
  entity_type: EntityType;
  payload: string;
}

interface SystemStateRow extends Record<string, SqlStorageValue> {
  payload: string;
}

interface SaveRequest {
  entityType: EntityType;
  entity: Event | Task | Routine;
}

interface DeleteRequest {
  entityType: EntityType;
  id: string;
}

interface PlanRequest {
  window: SchedulerWindow;
  localDate: string;
  timeZone: string;
  planningInstant: string;
  rules?: Partial<SchedulerRules>;
}

interface ExecutionRequest {
  action: "start" | "complete";
  entityType: ExecutableEntityType;
  id: string;
  occurredAt: string;
}

const ENTITY_TYPES: EntityType[] = ["event", "task", "routine"];
const EXECUTABLE_ENTITY_TYPES: ExecutableEntityType[] = ["task", "routine"];

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function isEntityType(value: unknown): value is EntityType {
  return typeof value === "string" && ENTITY_TYPES.includes(value as EntityType);
}

function isExecutableEntityType(value: unknown): value is ExecutableEntityType {
  return typeof value === "string" && EXECUTABLE_ENTITY_TYPES.includes(value as ExecutableEntityType);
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

function isPlanRequest(value: unknown): value is PlanRequest {
  if (!value || typeof value !== "object") return false;
  const body = value as Record<string, unknown>;
  const window = body.window as Record<string, unknown> | undefined;
  return (
    !!window &&
    typeof window.start === "string" &&
    typeof window.end === "string" &&
    typeof body.localDate === "string" &&
    typeof body.timeZone === "string" &&
    typeof body.planningInstant === "string"
  );
}

function isExecutionRequest(value: unknown): value is ExecutionRequest {
  if (!value || typeof value !== "object") return false;
  const body = value as Record<string, unknown>;
  return (
    (body.action === "start" || body.action === "complete") &&
    isExecutableEntityType(body.entityType) &&
    typeof body.id === "string" &&
    typeof body.occurredAt === "string"
  );
}

export class LifeOSUser extends DurableObject<CloudflareEnv> {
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

    if (request.method === "GET" && url.pathname === "/plan") {
      return json(this.getLatestPlan());
    }

    if (request.method === "POST" && url.pathname === "/plan") {
      return this.createPlan(await request.json());
    }

    if (request.method === "POST" && url.pathname === "/execution") {
      return this.updateExecution(await request.json());
    }

    if (request.method === "PUT" && url.pathname === "/entity") {
      return this.saveEntity((await request.json()) as SaveRequest);
    }

    if (request.method === "DELETE" && url.pathname === "/entity") {
      return this.deleteEntity((await request.json()) as DeleteRequest);
    }

    return json({ error: "Not found" }, 404);
  }

  private getSnapshot(): LifeOSSnapshot {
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

  private getLatestPlan(): SchedulePlan | null {
    const rows = this.ctx.storage.sql.exec<SystemStateRow>(
      "SELECT payload FROM system_state WHERE namespace = 'scheduler' LIMIT 1",
    );
    for (const row of rows) return JSON.parse(row.payload) as SchedulePlan;
    return null;
  }

  private getExecutableEntity(entityType: ExecutableEntityType, id: string): ExecutableEntity | null {
    const rows = this.ctx.storage.sql.exec<EntityRow>(
      "SELECT entity_type, payload FROM entities WHERE entity_type = ? AND id = ? LIMIT 1",
      entityType,
      id,
    );
    for (const row of rows) return JSON.parse(row.payload) as ExecutableEntity;
    return null;
  }

  private getActiveExecution(): { entityType: ExecutableEntityType; entity: ExecutableEntity } | null {
    const rows = this.ctx.storage.sql.exec<EntityRow>(
      "SELECT entity_type, payload FROM entities WHERE entity_type IN ('task', 'routine') ORDER BY updated_at ASC",
    );
    for (const row of rows) {
      const entity = JSON.parse(row.payload) as ExecutableEntity;
      if (isExecutionActive(entity)) {
        return { entityType: row.entity_type as ExecutableEntityType, entity };
      }
    }
    return null;
  }

  private createPlan(body: unknown): Response {
    if (!isPlanRequest(body)) {
      return json({ error: "Invalid daily planning request" }, 400);
    }

    try {
      const snapshot = this.getSnapshot();
      const rules: SchedulerRules = {
        ...DEFAULT_SCHEDULER_RULES,
        ...body.rules,
        workingWindows: body.rules?.workingWindows ?? DEFAULT_SCHEDULER_RULES.workingWindows,
      };
      const plan = deterministicScheduler.createPlan({
        window: body.window,
        localDate: body.localDate,
        timeZone: body.timeZone,
        planningInstant: body.planningInstant,
        events: snapshot.events,
        tasks: snapshot.tasks,
        routines: snapshot.routines.filter(
          (routine) => !completedOnLocalDate(routine, body.localDate, body.timeZone),
        ),
        rules,
      });
      const payload = JSON.stringify(plan);
      this.ctx.storage.sql.exec(
        `INSERT INTO system_state (namespace, payload, updated_at)
         VALUES ('scheduler', ?, ?)
         ON CONFLICT (namespace) DO UPDATE SET
           payload = excluded.payload,
           updated_at = excluded.updated_at`,
        payload,
        body.planningInstant,
      );
      this.ctx.storage.sql.exec(
        `INSERT INTO audit_history
         (id, occurred_at, actor, action, entity_type, entity_id, payload)
         VALUES (?, ?, 'scheduler', 'generate_plan', NULL, NULL, ?)`,
        crypto.randomUUID(),
        body.planningInstant,
        payload,
      );
      return json(plan);
    } catch (error) {
      return json(
        { error: error instanceof Error ? error.message : "Daily plan could not be generated" },
        400,
      );
    }
  }

  private updateExecution(body: unknown): Response {
    if (!isExecutionRequest(body)) {
      return json({ error: "Invalid execution request" }, 400);
    }

    try {
      const entity = this.getExecutableEntity(body.entityType, body.id);
      if (!entity) return json({ error: "Executable item not found" }, 404);

      if (body.action === "start") {
        const active = this.getActiveExecution();
        if (active && active.entity.id !== body.id) {
          return json(
            { error: `Finish ${active.entity.title} before starting another item` },
            409,
          );
        }
      }

      const updated = body.action === "start"
        ? startEntityExecution(entity, body.occurredAt)
        : completeEntityExecution(entity, body.occurredAt);
      const payload = JSON.stringify(updated);
      this.ctx.storage.sql.exec(
        `UPDATE entities SET payload = ?, updated_at = ? WHERE entity_type = ? AND id = ?`,
        payload,
        updated.updatedAt,
        body.entityType,
        body.id,
      );
      this.ctx.storage.sql.exec(
        `INSERT INTO audit_history
         (id, occurred_at, actor, action, entity_type, entity_id, payload)
         VALUES (?, ?, 'user', ?, ?, ?, ?)`,
        crypto.randomUUID(),
        body.occurredAt,
        body.action === "start" ? "execution_start" : "execution_complete",
        body.entityType,
        body.id,
        payload,
      );
      return json(updated);
    } catch (error) {
      return json(
        { error: error instanceof Error ? error.message : "Execution state could not be updated" },
        409,
      );
    }
  }

  private saveEntity(body: SaveRequest): Response {
    if (!isEntityType(body.entityType) || !isEntity(body.entity)) {
      return json({ error: "Invalid LifeOS entity" }, 400);
    }

    const payload = JSON.stringify(body.entity);
    this.ctx.storage.sql.exec(
      `INSERT INTO entities (entity_type, id, payload, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (entity_type, id) DO UPDATE SET
         payload = excluded.payload,
         updated_at = excluded.updated_at`,
      body.entityType,
      body.entity.id,
      payload,
      body.entity.updatedAt,
    );
    this.ctx.storage.sql.exec(
      `INSERT INTO audit_history
       (id, occurred_at, actor, action, entity_type, entity_id, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      crypto.randomUUID(),
      new Date().toISOString(),
      body.entity.source?.kind ?? "user",
      "save",
      body.entityType,
      body.entity.id,
      payload,
    );

    return new Response(null, { status: 204 });
  }

  private deleteEntity(body: DeleteRequest): Response {
    if (!isEntityType(body.entityType) || typeof body.id !== "string") {
      return json({ error: "Invalid entity reference" }, 400);
    }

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
      new Date().toISOString(),
      body.entityType,
      body.id,
    );

    return new Response(null, { status: 204 });
  }
}
