import type {
  Constraint,
  Course,
  EntityRelationship,
  EntityType,
  Event,
  Goal,
  Habit,
  HealthMetric,
  LifeOSEntity,
  LifeOSSnapshot,
  Project,
  Routine,
  Task,
} from "@lifeos/core";
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import { DurableObject } from "cloudflare:workers";
import {
  LEGACY_WORKSPACE_PATTERN,
  OWNER_SCHEME,
  OWNER_SCHEME_HEADER,
  OWNER_SUBJECT_HEADER,
} from "../server/lifeos-routing";
import {
  applyExecutionAction,
  ExecutionTransitionError,
  readActivePlanExecution,
  type ExecutionActionInput,
} from "./execution-orchestration";
import { ensureLifeOSSchema, type SqlExecutorLike } from "./schema";
import {
  readActivePlan,
  regeneratePersistedPlan,
  type RegeneratePlanOptions,
} from "./plan-orchestration";

interface EntityRow extends Record<string, SqlStorageValue> {
  entity_type: EntityType;
  id: string;
  payload: string;
  updated_at: string;
}

interface RelationshipRow extends Record<string, SqlStorageValue> {
  id: string;
  relationship_type: EntityRelationship["type"];
  from_type: EntityType;
  from_id: string;
  to_type: EntityType;
  to_id: string;
  role: string | null;
  created_at: string;
}

interface SystemStateRow extends Record<string, SqlStorageValue> {
  namespace: string;
  payload: string;
  updated_at: string;
}

interface AuditHistoryRow extends Record<string, SqlStorageValue> {
  id: string;
  occurred_at: string;
  actor: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  payload: string | null;
}

interface MetadataRow extends Record<string, SqlStorageValue> {
  key: string;
  value: string;
}

interface SaveRequest {
  entityType: EntityType;
  entity: LifeOSEntity;
}

interface DeleteRequest {
  entityType: EntityType;
  id: string;
}

interface MigrationPayload {
  entities: EntityRow[];
  systemState: SystemStateRow[];
  auditHistory: AuditHistoryRow[];
  metadata: MetadataRow[];
}

interface MigrationRequest {
  workspaceId: string;
  payload?: MigrationPayload;
}

interface OwnerIdentity {
  scheme: string;
  subject: string;
}

const ENTITY_TYPES: EntityType[] = [
  "event",
  "task",
  "routine",
  "goal",
  "project",
  "course",
  "habit",
  "health_metric",
  "constraint",
];
const RESERVED_METADATA_PREFIXES = ["owner_", "legacy_"];

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function isEntityType(value: unknown): value is EntityType {
  return typeof value === "string" && ENTITY_TYPES.includes(value as EntityType);
}

function isEntity(value: unknown): value is LifeOSEntity {
  if (!value || typeof value !== "object") return false;
  const entity = value as Record<string, unknown>;
  return (
    typeof entity.id === "string" &&
    typeof entity.createdAt === "string" &&
    typeof entity.updatedAt === "string"
  );
}

function isMigrationPayload(value: unknown): value is MigrationPayload {
  if (!value || typeof value !== "object") return false;
  const payload = value as Record<string, unknown>;
  return (
    Array.isArray(payload.entities) &&
    Array.isArray(payload.systemState) &&
    Array.isArray(payload.auditHistory) &&
    Array.isArray(payload.metadata)
  );
}

export class LifeOSUser extends DurableObject<CloudflareEnv> {
  constructor(state: DurableObjectState, env: CloudflareEnv) {
    super(state, env);

    state.storage.transactionSync(() => {
      ensureLifeOSSchema(state.storage.sql as unknown as SqlExecutorLike);
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/migration/claim") {
      return this.claimLegacyMigration(request);
    }
    if (request.method === "POST" && url.pathname === "/migration/finalize") {
      return this.finalizeLegacyMigration(request);
    }
    if (request.method === "POST" && url.pathname === "/migration/import") {
      const ownerError = this.ensureOwner(request);
      if (ownerError) return ownerError;
      return this.importLegacyMigration(request);
    }

    if (url.pathname === "/plan") {
      const ownerError = this.ensureOwner(request);
      if (ownerError) return ownerError;

      if (request.method === "GET") {
        const active = readActivePlan(this.ctx.storage.sql as unknown as SqlExecutorLike);
        return active ? json(active) : json({ error: "No active plan" }, 404);
      }
      if (request.method === "POST") return this.regeneratePlan(request);
    }

    if (url.pathname === "/execution") {
      const ownerError = this.ensureOwner(request);
      if (ownerError) return ownerError;

      if (request.method === "GET") {
        return json({ records: readActivePlanExecution(this.ctx.storage.sql as unknown as SqlExecutorLike) });
      }
      if (request.method === "POST") return this.executeBlock(request);
    }

    if (url.pathname === "/data") {
      const ownerError = this.ensureOwner(request);
      if (ownerError) return ownerError;

      if (request.method === "GET") return json(this.getSnapshot());
      if (request.method === "PUT") return this.saveEntity((await request.json()) as SaveRequest);
      if (request.method === "DELETE") return this.deleteEntity((await request.json()) as DeleteRequest);
    }

    return json({ error: "Not found" }, 404);
  }

  private ownerFromRequest(request: Request): OwnerIdentity | null {
    const scheme = request.headers.get(OWNER_SCHEME_HEADER);
    const subject = request.headers.get(OWNER_SUBJECT_HEADER);
    return scheme === OWNER_SCHEME && subject ? { scheme, subject } : null;
  }

  private metadataValue(key: string): string | null {
    const row = this.ctx.storage.sql
      .exec<MetadataRow>("SELECT key, value FROM metadata WHERE key = ?", key)
      .toArray()[0];
    return row?.value ?? null;
  }

  private putMetadata(key: string, value: string): void {
    this.ctx.storage.sql.exec(
      "INSERT INTO metadata (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      key,
      value,
    );
  }

  private ensureOwner(request: Request): Response | null {
    const owner = this.ownerFromRequest(request);
    if (!owner) return json({ error: "Authenticated owner context is required" }, 401);

    const outcome = this.ctx.storage.transactionSync(() => {
      const scheme = this.metadataValue("owner_scheme");
      const subject = this.metadataValue("owner_subject");

      if (scheme || subject) {
        return scheme === owner.scheme && subject === owner.subject ? "ok" : "mismatch";
      }

      this.putMetadata("owner_scheme", owner.scheme);
      this.putMetadata("owner_subject", owner.subject);
      this.putMetadata("owner_claimed_at", new Date().toISOString());
      return "claimed";
    });

    return outcome === "mismatch" ? json({ error: "LifeOS owner mismatch" }, 403) : null;
  }

  private async executeBlock(request: Request): Promise<Response> {
    let input: ExecutionActionInput;
    try {
      input = (await request.json()) as ExecutionActionInput;
    } catch {
      return json({ error: "Invalid execution request JSON" }, 400);
    }

    try {
      const result = applyExecutionAction(
        {
          sql: this.ctx.storage.sql as unknown as SqlExecutorLike,
          transaction: <T>(callback: () => T) => this.ctx.storage.transactionSync(callback),
        },
        input,
      );
      return json(result);
    } catch (error) {
      if (error instanceof ExecutionTransitionError) {
        return json({ error: error.message, code: error.code }, error.status);
      }
      console.error("LifeOS execution update failed", error);
      return json({ error: "Execution update failed" }, 500);
    }
  }

  private async regeneratePlan(request: Request): Promise<Response> {
    let options: RegeneratePlanOptions = {};
    try {
      const raw = await request.text();
      if (raw.trim()) options = JSON.parse(raw) as RegeneratePlanOptions;
    } catch {
      return json({ error: "Invalid plan request JSON" }, 400);
    }

    try {
      const result = regeneratePersistedPlan(
        {
          sql: this.ctx.storage.sql as unknown as SqlExecutorLike,
          transaction: <T>(callback: () => T) => this.ctx.storage.transactionSync(callback),
        },
        options,
      );
      return json(result);
    } catch (error) {
      if (error instanceof RangeError) return json({ error: error.message }, 400);
      console.error("LifeOS plan regeneration failed", error);
      return json({ error: "Plan regeneration failed" }, 500);
    }
  }

  private getSnapshot(): LifeOSSnapshot {
    const snapshot: LifeOSSnapshot = {
      ...EMPTY_SNAPSHOT,
      events: [],
      tasks: [],
      routines: [],
      goals: [],
      projects: [],
      courses: [],
      habits: [],
      healthMetrics: [],
      constraints: [],
      relationships: [],
    };
    const rows = this.ctx.storage.sql.exec<EntityRow>(
      "SELECT entity_type, id, payload, updated_at FROM entities ORDER BY updated_at ASC",
    );

    for (const row of rows) {
      const payload = JSON.parse(row.payload);
      if (row.entity_type === "event") snapshot.events.push(payload as Event);
      if (row.entity_type === "task") snapshot.tasks.push(payload as Task);
      if (row.entity_type === "routine") snapshot.routines.push(payload as Routine);
      if (row.entity_type === "goal") snapshot.goals.push(payload as Goal);
      if (row.entity_type === "project") snapshot.projects.push(payload as Project);
      if (row.entity_type === "course") snapshot.courses.push(payload as Course);
      if (row.entity_type === "habit") snapshot.habits.push(payload as Habit);
      if (row.entity_type === "health_metric") snapshot.healthMetrics.push(payload as HealthMetric);
      if (row.entity_type === "constraint") snapshot.constraints.push(payload as Constraint);
    }

    const relationships = this.ctx.storage.sql.exec<RelationshipRow>(
      `SELECT id, relationship_type, from_type, from_id, to_type, to_id, role, created_at
       FROM relationships ORDER BY created_at ASC`,
    );
    for (const row of relationships) {
      snapshot.relationships.push({
        id: row.id,
        type: row.relationship_type,
        from: { entityType: row.from_type, entityId: row.from_id },
        to: { entityType: row.to_type, entityId: row.to_id },
        role: row.role ?? undefined,
        createdAt: row.created_at,
      });
    }

    return snapshot;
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

  private exportMigrationPayload(): MigrationPayload {
    const metadata = this.ctx.storage.sql
      .exec<MetadataRow>("SELECT key, value FROM metadata ORDER BY key ASC")
      .toArray()
      .filter(
        (row) =>
          row.key !== "schema_version" &&
          !RESERVED_METADATA_PREFIXES.some((prefix) => row.key.startsWith(prefix)),
      );

    return {
      entities: this.ctx.storage.sql
        .exec<EntityRow>("SELECT entity_type, id, payload, updated_at FROM entities ORDER BY updated_at ASC")
        .toArray(),
      systemState: this.ctx.storage.sql
        .exec<SystemStateRow>("SELECT namespace, payload, updated_at FROM system_state ORDER BY namespace ASC")
        .toArray(),
      auditHistory: this.ctx.storage.sql
        .exec<AuditHistoryRow>(
          "SELECT id, occurred_at, actor, action, entity_type, entity_id, payload FROM audit_history ORDER BY occurred_at ASC",
        )
        .toArray(),
      metadata,
    };
  }

  private async claimLegacyMigration(request: Request): Promise<Response> {
    const owner = this.ownerFromRequest(request);
    if (!owner) return json({ error: "Authenticated owner context is required" }, 401);

    const body = (await request.json()) as MigrationRequest;
    if (typeof body.workspaceId !== "string" || !LEGACY_WORKSPACE_PATTERN.test(body.workspaceId)) {
      return json({ error: "Invalid legacy workspace" }, 400);
    }

    const outcome = this.ctx.storage.transactionSync(() => {
      const claimedScheme = this.metadataValue("legacy_claim_owner_scheme");
      const claimedSubject = this.metadataValue("legacy_claim_owner_subject");
      const claimedWorkspace = this.metadataValue("legacy_workspace_id");
      const status = this.metadataValue("legacy_migration_status");

      if (
        (claimedScheme && claimedScheme !== owner.scheme) ||
        (claimedSubject && claimedSubject !== owner.subject) ||
        (claimedWorkspace && claimedWorkspace !== body.workspaceId)
      ) {
        return "conflict";
      }

      if (!claimedSubject) {
        this.putMetadata("legacy_claim_owner_scheme", owner.scheme);
        this.putMetadata("legacy_claim_owner_subject", owner.subject);
        this.putMetadata("legacy_workspace_id", body.workspaceId);
        this.putMetadata("legacy_claimed_at", new Date().toISOString());
        this.putMetadata("legacy_migration_status", "claimed");
      }

      return status === "migrated" ? "migrated" : "claimed";
    });

    if (outcome === "conflict") {
      return json({ error: "Legacy workspace is already claimed" }, 409);
    }
    if (outcome === "migrated") return json({ status: "migrated" });

    return json({ status: "claimed", payload: this.exportMigrationPayload() });
  }

  private async finalizeLegacyMigration(request: Request): Promise<Response> {
    const owner = this.ownerFromRequest(request);
    if (!owner) return json({ error: "Authenticated owner context is required" }, 401);
    const body = (await request.json()) as MigrationRequest;

    const outcome = this.ctx.storage.transactionSync(() => {
      const scheme = this.metadataValue("legacy_claim_owner_scheme");
      const subject = this.metadataValue("legacy_claim_owner_subject");
      const workspaceId = this.metadataValue("legacy_workspace_id");

      if (scheme !== owner.scheme || subject !== owner.subject || workspaceId !== body.workspaceId) {
        return "conflict";
      }

      this.putMetadata("legacy_migration_status", "migrated");
      this.putMetadata("legacy_migrated_at", new Date().toISOString());
      return "ok";
    });

    return outcome === "conflict"
      ? json({ error: "Legacy workspace claim mismatch" }, 409)
      : json({ status: "migrated" });
  }

  private async importLegacyMigration(request: Request): Promise<Response> {
    const body = (await request.json()) as MigrationRequest;
    if (
      typeof body.workspaceId !== "string" ||
      !LEGACY_WORKSPACE_PATTERN.test(body.workspaceId) ||
      !isMigrationPayload(body.payload)
    ) {
      return json({ error: "Invalid migration payload" }, 400);
    }

    const existingSource = this.metadataValue("legacy_migration_source");
    if (existingSource === body.workspaceId) return json({ status: "already_migrated" });
    if (existingSource) return json({ error: "Authenticated LifeOS already migrated from another workspace" }, 409);

    const entityCount = this.ctx.storage.sql.exec<{ count: number }>("SELECT COUNT(*) AS count FROM entities").one().count;
    const systemCount = this.ctx.storage.sql.exec<{ count: number }>("SELECT COUNT(*) AS count FROM system_state").one().count;
    const auditCount = this.ctx.storage.sql.exec<{ count: number }>("SELECT COUNT(*) AS count FROM audit_history").one().count;
    if (entityCount > 0 || systemCount > 0 || auditCount > 0) {
      return json({ error: "Authenticated LifeOS already contains data" }, 409);
    }

    this.ctx.storage.transactionSync(() => {
      for (const row of body.payload!.entities) {
        this.ctx.storage.sql.exec(
          "INSERT INTO entities (entity_type, id, payload, updated_at) VALUES (?, ?, ?, ?)",
          row.entity_type,
          row.id,
          row.payload,
          row.updated_at,
        );
      }
      for (const row of body.payload!.systemState) {
        this.ctx.storage.sql.exec(
          "INSERT INTO system_state (namespace, payload, updated_at) VALUES (?, ?, ?)",
          row.namespace,
          row.payload,
          row.updated_at,
        );
      }
      for (const row of body.payload!.auditHistory) {
        this.ctx.storage.sql.exec(
          `INSERT INTO audit_history
           (id, occurred_at, actor, action, entity_type, entity_id, payload)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          row.id,
          row.occurred_at,
          row.actor,
          row.action,
          row.entity_type,
          row.entity_id,
          row.payload,
        );
      }
      for (const row of body.payload!.metadata) {
        if (
          row.key !== "schema_version" &&
          !RESERVED_METADATA_PREFIXES.some((prefix) => row.key.startsWith(prefix))
        ) {
          this.putMetadata(row.key, row.value);
        }
      }
      this.putMetadata("legacy_migration_source", body.workspaceId);
      this.putMetadata("legacy_migrated_at", new Date().toISOString());
    });

    return json({ status: "migrated" });
  }
}