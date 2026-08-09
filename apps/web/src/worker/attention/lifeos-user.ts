import type { EntityType, LifeOSEntity } from "@lifeos/core";
import {
  OWNER_SCHEME,
  OWNER_SCHEME_HEADER,
  OWNER_SUBJECT_HEADER,
} from "../../server/lifeos-routing";
import { readPlanningControl } from "../automatic-replanning";
import { LifeOSUser as BaseLifeOSUser } from "../lifeos-user";
import type { SchedulerStorage } from "../plan-orchestration";
import type { SqlExecutorLike } from "../schema";
import { processUnifiedAlarm } from "./alarm";
import {
  applyAttentionAction,
  attentionProjectionChanged,
  attentionStatusResponse,
  deletePushSubscription,
  enqueueAttentionEvaluation,
  evaluateAttentionNow,
  listPushSubscriptions,
  nextUnifiedWakeAt,
  readAttentionControl,
  readAttentionItems,
  readAttentionPreferences,
  updateAttentionPreferences,
  upsertPushSubscription,
} from "./orchestration";

interface MetadataRow extends Record<string, string | number | null | ArrayBuffer> {
  key: string;
  value: string;
}

interface EntityRow extends Record<string, string | number | null | ArrayBuffer> {
  payload: string;
}

interface DataMutation {
  entityType: EntityType;
  id: string;
  before: LifeOSEntity | null;
}

interface RequestContext {
  data?: DataMutation;
  executionPost: boolean;
  planPost: boolean;
  proposalApply: boolean;
  migrationImport: boolean;
  planningRevision: number;
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "cache-control": "no-store" } });
}

function isEntityType(value: unknown): value is EntityType {
  return ["event", "task", "routine", "goal", "project", "course", "habit", "health_metric", "constraint"].includes(String(value));
}

export class AttentionLifeOSUser extends BaseLifeOSUser {
  private readonly attentionState: DurableObjectState;
  private readonly attentionEnv: CloudflareEnv;

  constructor(state: DurableObjectState, env: CloudflareEnv) {
    super(state, env);
    this.attentionState = state;
    this.attentionEnv = env;
  }

  private attentionSql(): SqlExecutorLike {
    return this.attentionState.storage.sql as unknown as SqlExecutorLike;
  }

  private attentionStorage(): SchedulerStorage {
    return {
      sql: this.attentionSql(),
      transaction: <T>(callback: () => T) => this.attentionState.storage.transactionSync(callback),
    };
  }

  private metadata(key: string): string | null {
    return this.attentionSql()
      .exec<MetadataRow>("SELECT key, value FROM metadata WHERE key = ? LIMIT 1", key)
      .toArray()[0]?.value ?? null;
  }

  private ensureAttentionOwner(request: Request): Response | null {
    const scheme = request.headers.get(OWNER_SCHEME_HEADER);
    const subject = request.headers.get(OWNER_SUBJECT_HEADER);
    if (scheme !== OWNER_SCHEME || !subject) return json({ error: "Authenticated owner context is required" }, 401);
    const outcome = this.attentionState.storage.transactionSync(() => {
      const storedScheme = this.metadata("owner_scheme");
      const storedSubject = this.metadata("owner_subject");
      if (storedScheme || storedSubject) return storedScheme === scheme && storedSubject === subject ? "ok" : "mismatch";
      this.attentionSql().exec(
        "INSERT INTO metadata (key, value) VALUES ('owner_scheme', ?), ('owner_subject', ?), ('owner_claimed_at', ?)",
        scheme,
        subject,
        new Date().toISOString(),
      );
      return "claimed";
    });
    return outcome === "mismatch" ? json({ error: "LifeOS owner mismatch" }, 403) : null;
  }

  private readEntity(entityType: EntityType, id: string): LifeOSEntity | null {
    const row = this.attentionSql().exec<EntityRow>(
      "SELECT payload FROM entities WHERE entity_type = ? AND id = ? LIMIT 1",
      entityType,
      id,
    ).toArray()[0];
    return row ? JSON.parse(row.payload) as LifeOSEntity : null;
  }

  private async requestContext(request: Request): Promise<RequestContext> {
    const url = new URL(request.url);
    const context: RequestContext = {
      executionPost: url.pathname === "/execution" && request.method === "POST",
      planPost: url.pathname === "/plan" && request.method === "POST",
      proposalApply: false,
      migrationImport: url.pathname === "/migration/import" && request.method === "POST",
      planningRevision: readPlanningControl(this.attentionSql()).publishedRevision,
    };
    if (url.pathname === "/data" && (request.method === "PUT" || request.method === "DELETE")) {
      try {
        const body = await request.clone().json() as Record<string, unknown>;
        const entityType = body.entityType;
        const id = request.method === "PUT"
          ? (body.entity && typeof body.entity === "object" ? (body.entity as Record<string, unknown>).id : undefined)
          : body.id;
        if (isEntityType(entityType) && typeof id === "string") {
          context.data = { entityType, id, before: this.readEntity(entityType, id) };
        }
      } catch {
        // Base implementation owns request validation.
      }
    }
    if (url.pathname === "/ai/proposals" && request.method === "POST") {
      try {
        const body = await request.clone().json() as Record<string, unknown>;
        context.proposalApply = body.action === "apply";
      } catch {
        // Base implementation owns request validation.
      }
    }
    return context;
  }

  private async scheduleUnifiedAlarm(): Promise<void> {
    const now = new Date().toISOString();
    const next = nextUnifiedWakeAt(this.attentionSql(), now);
    if (!next) return;
    await this.attentionState.storage.setAlarm(Math.max(Date.parse(next), Date.now() + 1));
  }

  override async alarm(): Promise<void> {
    const now = new Date().toISOString();
    try {
      const outcome = await processUnifiedAlarm(this.attentionStorage(), this.attentionEnv, now);
      if (outcome.nextAlarmAt) {
        await this.attentionState.storage.setAlarm(Math.max(Date.parse(outcome.nextAlarmAt), Date.now() + 1));
      }
    } catch (error) {
      console.error("LifeOS attention/planning alarm failed", error);
      await this.scheduleUnifiedAlarm();
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/attention" || url.pathname === "/attention/preferences" || url.pathname === "/attention/push-subscriptions") {
      const ownerError = this.ensureAttentionOwner(request);
      if (ownerError) return ownerError;
      if (url.pathname === "/attention") return this.attentionRequest(request, url);
      if (url.pathname === "/attention/preferences") return this.preferenceRequest(request);
      return this.subscriptionRequest(request);
    }

    const context = await this.requestContext(request);
    const response = await super.fetch(request);
    if (!response.ok) return response;

    const at = new Date().toISOString();
    let reason: string | null = null;
    let immediate = false;

    if (context.data) {
      const after = this.readEntity(context.data.entityType, context.data.id);
      if (attentionProjectionChanged(context.data.entityType, context.data.before, after)) {
        reason = `${context.data.entityType}_${after ? "changed" : "deleted"}`;
      }
    }

    if (context.executionPost) {
      try {
        const result = await response.clone().json() as { idempotent?: boolean; record?: { status?: string } };
        if (result.idempotent === false) {
          reason = `execution_${result.record?.status ?? "changed"}`;
          immediate = true;
        }
      } catch {
        // A successful response with an unexpected body does not create a speculative trigger.
      }
    }

    if (context.planPost && readPlanningControl(this.attentionSql()).publishedRevision > context.planningRevision) {
      reason = "plan_published";
      immediate = true;
    }

    if (context.proposalApply) {
      try {
        const result = await response.clone().json() as { idempotent?: boolean };
        if (result.idempotent === false) reason = "ai_proposal_applied";
      } catch {
        // Ignore an unexpected successful response shape.
      }
    }

    if (context.migrationImport) reason = "legacy_import";

    if (reason) {
      this.attentionState.storage.transactionSync(() => enqueueAttentionEvaluation(this.attentionSql(), reason!, at, immediate));
      await this.scheduleUnifiedAlarm();
    }
    return response;
  }

  private async attentionRequest(request: Request, url: URL): Promise<Response> {
    if (request.method === "GET") {
      const includeResolved = url.searchParams.get("includeResolved") === "true";
      const limit = Number(url.searchParams.get("limit") ?? "100");
      if (includeResolved) {
        return json({
          items: readAttentionItems(this.attentionSql(), true, Number.isFinite(limit) ? limit : 100),
          control: readAttentionControl(this.attentionSql()),
          preferences: readAttentionPreferences(this.attentionSql()),
        });
      }
      return json(attentionStatusResponse(this.attentionSql()));
    }
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    return this.mutateAttention(request);
  }

  private async mutateAttention(request: Request): Promise<Response> {
    try {
      const body = await request.json() as Record<string, unknown>;
      const at = new Date().toISOString();
      if (body.action === "reevaluate") {
        const result = evaluateAttentionNow(this.attentionStorage(), at);
        await this.scheduleUnifiedAlarm();
        return json(result);
      }
      const item = this.attentionState.storage.transactionSync(() => applyAttentionAction(this.attentionSql(), body, at));
      await this.scheduleUnifiedAlarm();
      return json({ item });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Attention update failed";
      const status = message.includes("not found") ? 404 : 400;
      return json({ error: message, code: status === 404 ? "attention_not_found" : "invalid_attention_action" }, status);
    }
  }

  private async preferenceRequest(request: Request): Promise<Response> {
    if (request.method === "GET") return json({ preferences: readAttentionPreferences(this.attentionSql()), control: readAttentionControl(this.attentionSql()) });
    if (request.method !== "PUT") return json({ error: "Method not allowed" }, 405);
    try {
      const body = await request.json();
      const at = new Date().toISOString();
      const preferences = this.attentionState.storage.transactionSync(() => {
        const updated = updateAttentionPreferences(this.attentionSql(), body, at);
        enqueueAttentionEvaluation(this.attentionSql(), "attention_preferences_changed", at, true);
        return updated;
      });
      await this.scheduleUnifiedAlarm();
      return json({ preferences, control: readAttentionControl(this.attentionSql()) });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Invalid attention preferences", code: "invalid_attention_preferences" }, 400);
    }
  }

  private async subscriptionRequest(request: Request): Promise<Response> {
    if (request.method === "GET") {
      return json({
        vapidPublicKey: this.attentionEnv.VAPID_PUBLIC_KEY ?? null,
        subscriptions: listPushSubscriptions(this.attentionSql()).map(({ p256dh: _p256dh, auth: _auth, ...subscription }) => {
          void _p256dh; void _auth;
          return subscription;
        }),
      });
    }
    if (request.method === "POST") {
      try {
        const body = await request.json();
        const at = new Date().toISOString();
        const subscription = this.attentionState.storage.transactionSync(() => {
          const stored = upsertPushSubscription(this.attentionSql(), body, at);
          enqueueAttentionEvaluation(this.attentionSql(), "push_subscription_changed", at, true);
          return stored;
        });
        await this.scheduleUnifiedAlarm();
        const { p256dh: _p256dh, auth: _auth, ...safe } = subscription;
        void _p256dh; void _auth;
        return json({ subscription: safe, vapidPublicKey: this.attentionEnv.VAPID_PUBLIC_KEY ?? null }, 201);
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Invalid push subscription", code: "invalid_push_subscription" }, 400);
      }
    }
    if (request.method === "DELETE") {
      try {
        const body = await request.json() as { subscriptionId?: unknown };
        if (typeof body.subscriptionId !== "string") return json({ error: "subscriptionId is required", code: "invalid_push_subscription" }, 400);
        const removed = this.attentionState.storage.transactionSync(() => deletePushSubscription(this.attentionSql(), body.subscriptionId as string, new Date().toISOString()));
        return removed ? new Response(null, { status: 204 }) : json({ error: "Push subscription not found", code: "push_subscription_not_found" }, 404);
      } catch {
        return json({ error: "Invalid push subscription request", code: "invalid_push_subscription" }, 400);
      }
    }
    return json({ error: "Method not allowed" }, 405);
  }
}
