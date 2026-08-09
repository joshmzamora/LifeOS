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
  enqueuePlanningChange,
  PLANNING_CONTROL_NAMESPACE,
  planningStatusView,
  processPendingPlanning,
  schedulerProjectionChanged,
  triggerForEntity,
  type PlanningAffectedEntity,
  type PlanningTriggerCode,
} from "./automatic-replanning";
import {
  ATTENTION_CONTROL_NAMESPACE,
  enqueueAttentionEvaluation,
  listPushSubscriptions,
  mutateAttentionItem,
  readAttentionControl,
  readAttentionItems,
  readAttentionPreferences,
  removePushSubscription,
  updateAttentionPreferences,
  upsertPushSubscription,
  type AttentionPreferences,
} from "./attention";
import {
  createWebPushSender,
  nextUnifiedAlarmAt,
  processUnifiedAlarm,
} from "./alarm-coordinator";
import {
  AIContractError,
  assertNoOwnershipSelectors,
  isAICapabilityId,
  isAIToolName,
} from "./ai/contracts";
import {
  applyAIProposal,
  approveAIProposal,
  createAIProposal,
  listAIProposals,
  readAIProposal,
  rejectAIProposal,
} from "./ai/proposals";
import { assembleAIContext, invokeAITool } from "./ai/tools";
import { generateLifeOSAI } from "./ai/generation";
import { AIProviderError } from "./ai/provider-errors";
import {
  applyExecutionAction,
  ExecutionTransitionError,
  readActivePlanExecution,
  type ExecutionActionInput,
} from "./execution-orchestration";
import { ensureLifeOSSchema, type SqlExecutorLike } from "./schema";
import {
  readActivePlan,
  type RegeneratePlanOptions,
  type SchedulerStorage,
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
  private readonly lifeOSEnv: CloudflareEnv;

  constructor(state: DurableObjectState, env: CloudflareEnv) {
    super(state, env);
    this.lifeOSEnv = env;

    state.storage.transactionSync(() => {
      ensureLifeOSSchema(state.storage.sql as unknown as SqlExecutorLike);
    });
  }

  async alarm(): Promise<void> {
    const now = new Date().toISOString();
    try {
      const cycle = await processUnifiedAlarm(this.schedulerStorage(), now, this.pushSender());
      if (cycle.nextAlarmAt) await this.ctx.storage.setAlarm(Date.parse(cycle.nextAlarmAt));
      else await this.ctx.storage.deleteAlarm();
    } catch (error) {
      console.error("LifeOS unified alarm failed", error);
      await this.schedulePlanningAlarm();
    }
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
        const active = readActivePlan(this.sql());
        const planning = planningStatusView(this.sql());
        return active ? json({ ...active, planning }) : json({ error: "No active plan", planning }, 404);
      }
      if (request.method === "POST") return this.regeneratePlan(request);
    }

    if (url.pathname === "/execution") {
      const ownerError = this.ensureOwner(request);
      if (ownerError) return ownerError;

      if (request.method === "GET") {
        return json({ records: readActivePlanExecution(this.sql()) });
      }
      if (request.method === "POST") return this.executeBlock(request);
    }

    if (url.pathname === "/ai/context" || url.pathname === "/ai/tool" || url.pathname === "/ai/proposals" || url.pathname === "/ai/generate") {
    const ownerError = this.ensureOwner(request);
    if (ownerError) return ownerError;

    if (url.pathname === "/ai/context" && request.method === "POST") return this.aiContext(request);
    if (url.pathname === "/ai/generate" && request.method === "POST") return this.aiGenerate(request);
    if (url.pathname === "/ai/tool" && request.method === "POST") return this.aiTool(request);
    if (url.pathname === "/ai/proposals" && request.method === "GET") return this.getAIProposals(url);
    if (url.pathname === "/ai/proposals" && request.method === "POST") return this.mutateAIProposal(request);
    return json({ error: "Method not allowed" }, 405);
  }

    if (
      url.pathname === "/attention" ||
      url.pathname === "/attention/preferences" ||
      url.pathname === "/attention/push-subscriptions"
    ) {
      const ownerError = this.ensureOwner(request);
      if (ownerError) return ownerError;

      if (url.pathname === "/attention" && request.method === "GET") return this.getAttention(url);
      if (url.pathname === "/attention" && request.method === "POST") return this.mutateAttention(request);
      if (url.pathname === "/attention/preferences" && request.method === "GET") {
        return json({ preferences: readAttentionPreferences(this.sql()), control: readAttentionControl(this.sql()) });
      }
      if (url.pathname === "/attention/preferences" && request.method === "PUT") return this.putAttentionPreferences(request);
      if (url.pathname === "/attention/push-subscriptions" && request.method === "GET") {
        return json({ subscriptions: listPushSubscriptions(this.sql()) });
      }
      if (url.pathname === "/attention/push-subscriptions" && (request.method === "POST" || request.method === "DELETE")) {
        return this.mutatePushSubscription(request);
      }
      return json({ error: "Method not allowed" }, 405);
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

  private sql(): SqlExecutorLike {
    return this.ctx.storage.sql as unknown as SqlExecutorLike;
  }

  private schedulerStorage(): SchedulerStorage {
    return {
      sql: this.sql(),
      transaction: <T>(callback: () => T) => this.ctx.storage.transactionSync(callback),
    };
  }

  private pushSender() {
    const subject = this.lifeOSEnv.WEB_PUSH_VAPID_SUBJECT;
    const publicKey = this.lifeOSEnv.WEB_PUSH_VAPID_PUBLIC_KEY;
    const privateJwk = this.lifeOSEnv.WEB_PUSH_VAPID_PRIVATE_JWK;
    if (!subject || !publicKey || !privateJwk) return null;
    try {
      const parsed = JSON.parse(privateJwk) as JsonWebKey;
      const ttl = Number(this.lifeOSEnv.WEB_PUSH_TTL_SECONDS ?? "3600");
      return createWebPushSender(this.schedulerStorage(), {
        vapidSubject: subject,
        vapidPublicKey: publicKey,
        vapidPrivateJwk: parsed,
        ttlSeconds: Number.isFinite(ttl) ? ttl : 3600,
      });
    } catch {
      return null;
    }
  }

  private async schedulePlanningAlarm(): Promise<void> {
    const next = nextUnifiedAlarmAt(this.schedulerStorage(), new Date().toISOString());
    if (next) await this.ctx.storage.setAlarm(Date.parse(next));
    else await this.ctx.storage.deleteAlarm();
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

    const at = new Date().toISOString();
    let planningEnqueued = false;
    let attentionEnqueued = false;
    try {
      const result = applyExecutionAction(
        this.schedulerStorage(),
        input,
        at,
        {
          onApplied: (applied, action) => {
            enqueueAttentionEvaluation(this.sql(), `execution_${action.action}`, at, true);
            attentionEnqueued = true;
            if (action.action === "start") return;
            const triggerCode: PlanningTriggerCode = action.action === "complete"
              ? "execution_completed"
              : action.action === "partial"
                ? "execution_partial"
                : "execution_skipped";
            enqueuePlanningChange(this.sql(), {
              triggerCode,
              affectedEntities: [{
                entityType: "execution",
                entityId: applied.record.entityId,
                occurrenceKey: applied.record.occurrenceKey,
              }],
              changedFields: ["execution_history"],
            }, at);
            planningEnqueued = true;
          },
        },
      );
      if (planningEnqueued || attentionEnqueued) await this.schedulePlanningAlarm();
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

    const at = options.asOf ?? new Date().toISOString();
    try {
      this.ctx.storage.transactionSync(() => {
        enqueuePlanningChange(this.sql(), {
          triggerCode: "manual_replan",
          changedFields: ["manual_replan"],
        }, at, true);
      });
      const { asOf: _asOf, ...automaticOptions } = options;
      void _asOf;
      const outcome = processPendingPlanning(this.schedulerStorage(), at, automaticOptions);
      if (outcome.status === "published") {
        this.ctx.storage.transactionSync(() => enqueueAttentionEvaluation(this.sql(), "plan_published", at, true));
      }
      await this.schedulePlanningAlarm();

      if (outcome.status === "blocked") {
        return json({ error: outcome.planning.lastError?.message ?? "Plan regeneration blocked", planning: outcome.planning }, 400);
      }
      if (outcome.status === "retry_scheduled" || outcome.status === "error") {
        return json({ error: "Plan regeneration failed", planning: outcome.planning }, 500);
      }
      if (outcome.result) return json({ ...outcome.result, planning: outcome.planning });

      const active = readActivePlan(this.sql());
      if (active) {
        const unscheduled = outcome.planning.lastChange?.unscheduled ?? [];
        return json({
          ...active,
          unscheduled,
          unscheduledEntityIds: [...new Set(unscheduled.map((item) => item.entityId))].sort(),
          diagnostics: [],
          reusedPreviousPlan: true,
          planning: outcome.planning,
        });
      }
      return json({ error: "No active plan", planning: outcome.planning }, 409);
    } catch (error) {
      if (error instanceof RangeError) return json({ error: error.message }, 400);
      console.error("LifeOS plan regeneration failed", error);
      return json({ error: "Plan regeneration failed" }, 500);
    }
  }

  private async aiGenerate(request: Request): Promise<Response> {
    try {
      const body = (await request.json()) as unknown;
      assertNoOwnershipSelectors(body);
      const result = await generateLifeOSAI(
        { storage: this.schedulerStorage(), env: this.lifeOSEnv },
        body,
        new Date().toISOString(),
      );
      return json(result);
    } catch (error) {
      return this.aiErrorResponse(error, "AI generation failed");
    }
  }

  private async aiContext(request: Request): Promise<Response> {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    assertNoOwnershipSelectors(body);
    if (!isAICapabilityId(body.capabilityId)) {
      return json({ error: "Unsupported AI capability", code: "unsupported_capability" }, 400);
    }
    const at = typeof body.at === "string" ? body.at : new Date().toISOString();
    return json(assembleAIContext(this.schedulerStorage(), body.capabilityId, at));
  } catch (error) {
    return this.aiErrorResponse(error, "AI context assembly failed");
  }
}

private async aiTool(request: Request): Promise<Response> {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    assertNoOwnershipSelectors(body);
    if (!isAIToolName(body.tool)) {
      return json({ error: "Unsupported AI tool", code: "unsupported_tool" }, 400);
    }
    const at = typeof body.at === "string" ? body.at : new Date().toISOString();
    return json({ result: invokeAITool(this.schedulerStorage(), body.tool, body.input ?? {}, at) });
  } catch (error) {
    return this.aiErrorResponse(error, "AI tool failed");
  }
}

private getAIProposals(url: URL): Response {
  try {
    const proposalId = url.searchParams.get("proposalId");
    if (proposalId) {
      const proposal = readAIProposal(this.sql(), proposalId);
      return proposal ? json({ proposal }) : json({ error: "AI proposal was not found", code: "proposal_not_found" }, 404);
    }
    const rawLimit = url.searchParams.get("limit");
    const limit = rawLimit === null ? 25 : Number(rawLimit);
    return json({ proposals: listAIProposals(this.sql(), limit) });
  } catch (error) {
    return this.aiErrorResponse(error, "AI proposal retrieval failed");
  }
}

private async mutateAIProposal(request: Request): Promise<Response> {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    assertNoOwnershipSelectors(body);
    const action = body.action;
    const at = new Date().toISOString();

    if (action === "create") {
      if (!isAICapabilityId(body.capabilityId)) {
        return json({ error: "Unsupported AI capability", code: "unsupported_capability" }, 400);
      }
      const proposal = createAIProposal(
        this.schedulerStorage(),
        { capabilityId: body.capabilityId, draft: body.draft },
        at,
      );
      return json({ proposal }, 201);
    }

    if (typeof body.proposalId !== "string" || !body.proposalId) {
      return json({ error: "proposalId is required", code: "invalid_schema" }, 400);
    }
    if (action === "approve") return json(approveAIProposal(this.schedulerStorage(), body.proposalId, at));
    if (action === "reject") return json(rejectAIProposal(this.schedulerStorage(), body.proposalId, at));
    if (action === "apply") {
      const result = applyAIProposal(this.schedulerStorage(), body.proposalId, at);
      if (!result.idempotent) {
        this.ctx.storage.transactionSync(() => enqueueAttentionEvaluation(this.sql(), "ai_proposal_applied", at));
      }
      if (result.replanEnqueued || !result.idempotent) await this.schedulePlanningAlarm();
      return json(result);
    }
    return json({ error: "Unsupported proposal action", code: "invalid_action" }, 400);
  } catch (error) {
    return this.aiErrorResponse(error, "AI proposal operation failed");
  }
}

private aiErrorResponse(error: unknown, fallback: string): Response {
  if (error instanceof AIProviderError) {
    return json({ error: error.message, code: error.code }, error.status);
  }
  if (error instanceof AIContractError) {
    return json({ error: error.message, code: error.code }, error.status);
  }
  if (error instanceof SyntaxError) {
    return json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }
  console.error(fallback, error);
  return json({ error: fallback }, 500);
}

  private getAttention(url: URL): Response {
    const includeResolved = url.searchParams.get("includeResolved") === "true";
    const rawLimit = Number(url.searchParams.get("limit") ?? "100");
    return json({
      items: readAttentionItems(this.sql(), includeResolved, Number.isFinite(rawLimit) ? rawLimit : 100),
      preferences: readAttentionPreferences(this.sql()),
      control: readAttentionControl(this.sql()),
    });
  }

  private async mutateAttention(request: Request): Promise<Response> {
    try {
      const body = (await request.json()) as Record<string, unknown>;
      if (typeof body.attentionId !== "string" || !body.attentionId) {
        return json({ error: "attentionId is required", code: "invalid_attention_reference" }, 400);
      }
      if (body.action !== "acknowledge" && body.action !== "snooze") {
        return json({ error: "Unsupported attention action", code: "invalid_action" }, 400);
      }
      const at = new Date().toISOString();
      const item = this.ctx.storage.transactionSync(() => mutateAttentionItem(
        this.sql(),
        body.attentionId as string,
        body.action as "acknowledge" | "snooze",
        at,
        typeof body.snoozeMinutes === "number" ? body.snoozeMinutes : undefined,
      ));
      await this.schedulePlanningAlarm();
      return json({ item, control: readAttentionControl(this.sql()) });
    } catch (error) {
      if (error instanceof SyntaxError) return json({ error: "Invalid JSON", code: "invalid_json" }, 400);
      if (error instanceof Error && error.message === "attention_not_found") {
        return json({ error: "Attention item was not found", code: "attention_not_found" }, 404);
      }
      return json({ error: "Attention update failed" }, 500);
    }
  }

  private async putAttentionPreferences(request: Request): Promise<Response> {
    try {
      const body = (await request.json()) as Partial<Omit<AttentionPreferences, "version">>;
      const at = new Date().toISOString();
      const preferences = this.ctx.storage.transactionSync(() => {
        const next = updateAttentionPreferences(this.sql(), body, at);
        enqueueAttentionEvaluation(this.sql(), "attention_preferences_changed", at, true);
        return next;
      });
      await this.schedulePlanningAlarm();
      return json({ preferences, control: readAttentionControl(this.sql()) });
    } catch (error) {
      if (error instanceof SyntaxError) return json({ error: "Invalid JSON", code: "invalid_json" }, 400);
      return json({ error: "Attention preferences update failed" }, 400);
    }
  }

  private async mutatePushSubscription(request: Request): Promise<Response> {
    try {
      const body = (await request.json()) as Record<string, unknown>;
      const at = new Date().toISOString();
      if (request.method === "DELETE") {
        if (typeof body.endpoint !== "string" || !body.endpoint) {
          return json({ error: "endpoint is required", code: "invalid_push_subscription" }, 400);
        }
        this.ctx.storage.transactionSync(() => removePushSubscription(this.sql(), body.endpoint as string, at));
        return new Response(null, { status: 204 });
      }
      const source = body.subscription && typeof body.subscription === "object"
        ? body.subscription as Record<string, unknown>
        : body;
      const keys = source.keys && typeof source.keys === "object"
        ? source.keys as Record<string, unknown>
        : source;
      if (
        typeof source.endpoint !== "string" ||
        typeof keys.p256dh !== "string" ||
        typeof keys.auth !== "string"
      ) {
        return json({ error: "Invalid push subscription", code: "invalid_push_subscription" }, 400);
      }
      const subscription = this.ctx.storage.transactionSync(() => upsertPushSubscription(this.sql(), {
        endpoint: source.endpoint as string,
        p256dh: keys.p256dh as string,
        auth: keys.auth as string,
        userAgent: typeof body.userAgent === "string" ? body.userAgent : undefined,
      }, at));
      return json({ subscription }, 201);
    } catch (error) {
      if (error instanceof SyntaxError) return json({ error: "Invalid JSON", code: "invalid_json" }, 400);
      if (error instanceof Error && error.message === "invalid_push_subscription") {
        return json({ error: "Invalid push subscription", code: "invalid_push_subscription" }, 400);
      }
      return json({ error: "Push subscription update failed" }, 500);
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

  private async saveEntity(body: SaveRequest): Promise<Response> {
    if (!isEntityType(body.entityType) || !isEntity(body.entity)) {
      return json({ error: "Invalid LifeOS entity" }, 400);
    }

    const at = new Date().toISOString();
    let planningEnqueued = false;
    let attentionEnqueued = false;
    const payload = JSON.stringify(body.entity);
    this.ctx.storage.transactionSync(() => {
      const existing = this.ctx.storage.sql
        .exec<EntityRow>(
          "SELECT entity_type, id, payload, updated_at FROM entities WHERE entity_type = ? AND id = ? LIMIT 1",
          body.entityType,
          body.entity.id,
        )
        .toArray()[0];
      const previous = existing ? (JSON.parse(existing.payload) as LifeOSEntity) : null;

      this.ctx.storage.sql.exec(
        `INSERT INTO entities (entity_type, id, payload, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (entity_type, id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
        body.entityType,
        body.entity.id,
        payload,
        body.entity.updatedAt,
      );
      this.ctx.storage.sql.exec(
        `INSERT INTO audit_history
         (id, occurred_at, actor, action, entity_type, entity_id, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        crypto.randomUUID(), at, body.entity.source?.kind ?? "user", "save", body.entityType, body.entity.id, payload,
      );

      const triggerCode = triggerForEntity(body.entityType);
      if (triggerCode && schedulerProjectionChanged(body.entityType, previous, body.entity)) {
        enqueuePlanningChange(this.sql(), {
          triggerCode,
          affectedEntities: [{ entityType: body.entityType, entityId: body.entity.id }],
          changedFields: [`${body.entityType}.scheduler_projection`],
        }, at);
        planningEnqueued = true;
      }
      if ((body.entityType === "task" || body.entityType === "event") && existing?.payload !== payload) {
        enqueueAttentionEvaluation(this.sql(), `${body.entityType}_changed`, at);
        attentionEnqueued = true;
      }
    });

    if (planningEnqueued || attentionEnqueued) await this.schedulePlanningAlarm();
    return new Response(null, { status: 204 });
  }

  private async deleteEntity(body: DeleteRequest): Promise<Response> {
    if (!isEntityType(body.entityType) || typeof body.id !== "string") {
      return json({ error: "Invalid entity reference" }, 400);
    }

    const at = new Date().toISOString();
    let planningEnqueued = false;
    let attentionEnqueued = false;
    this.ctx.storage.transactionSync(() => {
      const existing = this.ctx.storage.sql
        .exec<EntityRow>(
          "SELECT entity_type, id, payload, updated_at FROM entities WHERE entity_type = ? AND id = ? LIMIT 1",
          body.entityType,
          body.id,
        )
        .toArray()[0];
      const previous = existing ? (JSON.parse(existing.payload) as LifeOSEntity) : null;

      this.ctx.storage.sql.exec("DELETE FROM entities WHERE entity_type = ? AND id = ?", body.entityType, body.id);
      this.ctx.storage.sql.exec(
        `INSERT INTO audit_history
         (id, occurred_at, actor, action, entity_type, entity_id, payload)
         VALUES (?, ?, 'user', 'delete', ?, ?, NULL)`,
        crypto.randomUUID(), at, body.entityType, body.id,
      );

      const triggerCode = triggerForEntity(body.entityType);
      if (triggerCode && previous && schedulerProjectionChanged(body.entityType, previous, null)) {
        enqueuePlanningChange(this.sql(), {
          triggerCode,
          affectedEntities: [{ entityType: body.entityType, entityId: body.id }],
          changedFields: [`${body.entityType}.deleted`],
        }, at);
        planningEnqueued = true;
      }
      if (previous && (body.entityType === "task" || body.entityType === "event")) {
        enqueueAttentionEvaluation(this.sql(), `${body.entityType}_deleted`, at);
        attentionEnqueued = true;
      }
    });

    if (planningEnqueued || attentionEnqueued) await this.schedulePlanningAlarm();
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
        .toArray()
        .filter((row) => row.namespace !== PLANNING_CONTROL_NAMESPACE && row.namespace !== ATTENTION_CONTROL_NAMESPACE),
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

    const at = new Date().toISOString();
    let enqueued = false;
    this.ctx.storage.transactionSync(() => {
      const affected: PlanningAffectedEntity[] = [];
      for (const row of body.payload!.entities) {
        this.ctx.storage.sql.exec(
          "INSERT INTO entities (entity_type, id, payload, updated_at) VALUES (?, ?, ?, ?)",
          row.entity_type, row.id, row.payload, row.updated_at,
        );
        if (triggerForEntity(row.entity_type)) affected.push({ entityType: row.entity_type, entityId: row.id });
      }
      let hasPlanningPreferences = false;
      for (const row of body.payload!.systemState) {
        if (row.namespace === PLANNING_CONTROL_NAMESPACE || row.namespace === ATTENTION_CONTROL_NAMESPACE) continue;
        this.ctx.storage.sql.exec(
          "INSERT INTO system_state (namespace, payload, updated_at) VALUES (?, ?, ?)",
          row.namespace, row.payload, row.updated_at,
        );
        if (row.namespace === "planning_preferences") hasPlanningPreferences = true;
      }
      for (const row of body.payload!.auditHistory) {
        this.ctx.storage.sql.exec(
          `INSERT INTO audit_history
           (id, occurred_at, actor, action, entity_type, entity_id, payload)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          row.id, row.occurred_at, row.actor, row.action, row.entity_type, row.entity_id, row.payload,
        );
      }
      for (const row of body.payload!.metadata) {
        if (row.key !== "schema_version" && !RESERVED_METADATA_PREFIXES.some((prefix) => row.key.startsWith(prefix))) {
          this.putMetadata(row.key, row.value);
        }
      }
      this.putMetadata("legacy_migration_source", body.workspaceId);
      this.putMetadata("legacy_migrated_at", at);

      if (affected.length > 0 || hasPlanningPreferences) {
        enqueuePlanningChange(this.sql(), {
          triggerCode: "legacy_import",
          affectedEntities: affected,
          changedFields: hasPlanningPreferences ? ["legacy_import", "planning_preferences"] : ["legacy_import"],
        }, at);
        enqueued = true;
      }
      if (body.payload!.entities.length > 0 || body.payload!.systemState.length > 0) {
        enqueueAttentionEvaluation(this.sql(), "legacy_import", at, true);
        enqueued = true;
      }
    });

    if (enqueued) await this.schedulePlanningAlarm();
    return json({ status: "migrated" });
  }
}
