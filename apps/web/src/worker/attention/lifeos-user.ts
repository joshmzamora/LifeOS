import type { EntityType, LifeOSEntity } from "@lifeos/core";
import {
  OWNER_SCHEME,
  OWNER_SCHEME_HEADER,
  OWNER_SUBJECT_HEADER,
} from "../../server/lifeos-routing";
import {
  hasInProgressActiveBlock,
  planningStatusView,
} from "../automatic-replanning";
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
  nextAttentionWakeAt,
  processPendingAttention,
  readAttentionControl,
  readAttentionItems,
  readAttentionPreferences,
  updateAttentionPreferences,
  upsertPushSubscription,
} from "./orchestration";
import type { PushRuntimeEnv } from "./push";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

interface MetadataRow extends Record<string, SqlScalar> {
  key: string;
  value: string;
}

interface EntityRow extends Record<string, SqlScalar> {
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

function isAttentionEntityType(value: unknown): value is EntityType {
  return ["event", "task", "project", "constraint"].includes(String(value));
}

function earliest(values: Array<string | undefined>): string | undefined {
  return values.filter((value): value is string => Boolean(value)).sort()[0];
}

export class AttentionLifeOSUser extends BaseLifeOSUser {
  private readonly attentionState: DurableObjectState;
  private readonly attentionEnv: CloudflareEnv;

  constructor(state: DurableObjectState, env: CloudflareEnv) {
    super(state, env);
    this.attentionState = state;
    this.attentionEnv = env;
    const at = new Date().toISOString();
    state.storage.transactionSync(() => {
      const sql = state.storage.sql as unknown as SqlExecutorLike;
      const control = readAttentionControl(sql);
      if (control.attentionStateVersion === 0 && !control.pending && !control.lastEvaluatedAt) {
        enqueueAttentionEvaluation(sql, "attention_bootstrap", at, true);
      }
    });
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

  private attentionMetadataValue(key: string): string | null {
    return this.attentionSql().exec<MetadataRow>(
      "SELECT key, value FROM metadata WHERE key = ? LIMIT 1",
      key,
    ).toArray()[0]?.value ?? null;
  }

  private putAttentionMetadata(key: string, value: string): void {
    this.attentionSql().exec(
      "INSERT INTO metadata (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      key,
      value,
    );
  }

  private ensureAttentionOwner(request: Request): Response | null {
    const scheme = request.headers.get(OWNER_SCHEME_HEADER);
    const subject = request.headers.get(OWNER_SUBJECT_HEADER);
    if (scheme !== OWNER_SCHEME || !subject) return json({ error: "Authenticated owner context is required" }, 401);

    const outcome = this.attentionState.storage.transactionSync(() => {
      const storedScheme = this.attentionMetadataValue("owner_scheme");
      const storedSubject = this.attentionMetadataValue("owner_subject");
      if (storedScheme || storedSubject) return storedScheme === scheme && storedSubject === subject ? "ok" : "mismatch";
      this.putAttentionMetadata("owner_scheme", scheme);
      this.putAttentionMetadata("owner_subject", subject);
      this.putAttentionMetadata("owner_claimed_at", new Date().toISOString());
      return "claimed";
    });
    return outcome === "mismatch" ? json({ error: "LifeOS owner mismatch" }, 403) : null;
  }

  private readAttentionEntity(entityType: EntityType, id: string): LifeOSEntity | null {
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
      planningRevision: planningStatusView(this.attentionSql()).publishedRevision,
    };

    if (url.pathname === "/data" && (request.method === "PUT" || request.method === "DELETE")) {
      try {
        const body = await request.clone().json() as Record<string, unknown>;
        const entityType = body.entityType;
        const id = request.method === "PUT"
          ? body.entity && typeof body.entity === "object" && !Array.isArray(body.entity)
            ? (body.entity as Record<string, unknown>).id
            : undefined
          : body.id;
        if (isAttentionEntityType(entityType) && typeof id === "string") {
          context.data = { entityType, id, before: this.readAttentionEntity(entityType, id) };
        }
      } catch {
        // The base Durable Object owns request validation.
      }
    }

    if (url.pathname === "/ai/proposals" && request.method === "POST") {
      try {
        const body = await request.clone().json() as Record<string, unknown>;
        context.proposalApply = body.action === "apply";
      } catch {
        // The base Durable Object owns request validation.
      }
    }
    return context;
  }

  private async scheduleAttentionAlarm(at = new Date().toISOString()): Promise<void> {
    const planning = planningStatusView(this.attentionSql());
    let planningWake = planning.pending?.notBefore;
    if (
      planningWake &&
      Date.parse(planningWake) <= Date.parse(at) &&
      hasInProgressActiveBlock(this.attentionSql())
    ) {
      planningWake = undefined;
    }
    const next = earliest([planningWake, nextAttentionWakeAt(this.attentionSql(), at)]);
    if (!next) {
      await this.attentionState.storage.deleteAlarm();
      return;
    }
    await this.attentionState.storage.setAlarm(Math.max(Date.parse(next), Date.parse(at) + 1));
  }

  override async alarm(): Promise<void> {
    const now = new Date().toISOString();
    try {
      await processUnifiedAlarm(
        this.attentionStorage(),
        this.attentionEnv as PushRuntimeEnv,
        now,
      );
    } catch (error) {
      console.error("LifeOS attention/planning alarm failed", error);
    }
    await this.scheduleAttentionAlarm(now);
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const at = new Date().toISOString();
    await this.scheduleAttentionAlarm(at);

    if (
      url.pathname === "/attention" ||
      url.pathname === "/attention/preferences" ||
      url.pathname === "/attention/push-subscriptions"
    ) {
      const ownerError = this.ensureAttentionOwner(request);
      if (ownerError) return ownerError;
      if (url.pathname === "/attention") return this.attentionRequest(request, url);
      if (url.pathname === "/attention/preferences") return this.preferenceRequest(request);
      return this.subscriptionRequest(request);
    }

    const context = await this.requestContext(request);
    const response = await super.fetch(request);
    if (!response.ok) return response;

    const mutationAt = new Date().toISOString();
    const reasons: Array<{ reason: string; immediate: boolean }> = [];

    if (context.data) {
      const after = this.readAttentionEntity(context.data.entityType, context.data.id);
      if (attentionProjectionChanged(context.data.entityType, context.data.before, after)) {
        reasons.push({ reason: `${context.data.entityType}_${after ? "changed" : "deleted"}`, immediate: false });
      }
    }

    if (context.executionPost) {
      try {
        const result = await response.clone().json() as { idempotent?: boolean; record?: { status?: string } };
        if (result.idempotent === false) {
          reasons.push({ reason: `execution_${result.record?.status ?? "changed"}`, immediate: true });
        }
      } catch {
        // Successful response without expected JSON does not create a speculative trigger.
      }
    }

    if (context.planPost && planningStatusView(this.attentionSql()).publishedRevision > context.planningRevision) {
      reasons.push({ reason: "plan_published", immediate: true });
    }

    if (context.proposalApply) {
      try {
        const result = await response.clone().json() as { idempotent?: boolean };
        if (result.idempotent === false) reasons.push({ reason: "ai_proposal_applied", immediate: true });
      } catch {
        // Successful response without expected JSON does not create a speculative trigger.
      }
    }

    if (context.migrationImport) reasons.push({ reason: "legacy_import", immediate: true });

    if (reasons.length > 0) {
      this.attentionState.storage.transactionSync(() => {
        for (const entry of reasons) {
          enqueueAttentionEvaluation(this.attentionSql(), entry.reason, mutationAt, entry.immediate);
        }
      });
    }
    await this.scheduleAttentionAlarm(mutationAt);
    return response;
  }

  private async attentionRequest(request: Request, url: URL): Promise<Response> {
    const at = new Date().toISOString();
    if (request.method === "GET") {
      processPendingAttention(this.attentionStorage(), at);
      const includeResolved = url.searchParams.get("includeResolved") === "true";
      const limit = Number(url.searchParams.get("limit") ?? "100");
      await this.scheduleAttentionAlarm(at);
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
        await this.scheduleAttentionAlarm(at);
        return json(result);
      }
      const item = this.attentionState.storage.transactionSync(() => applyAttentionAction(this.attentionSql(), body, at));
      await this.scheduleAttentionAlarm(at);
      return json({ item });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Attention update failed";
      const status = message.includes("not found") ? 404 : 400;
      return json({ error: message, code: status === 404 ? "attention_not_found" : "invalid_attention_action" }, status);
    }
  }

  private async preferenceRequest(request: Request): Promise<Response> {
    if (request.method === "GET") {
      return json({ preferences: readAttentionPreferences(this.attentionSql()), control: readAttentionControl(this.attentionSql()) });
    }
    if (request.method !== "PUT") return json({ error: "Method not allowed" }, 405);
    try {
      const body = await request.json();
      const at = new Date().toISOString();
      const preferences = this.attentionState.storage.transactionSync(() => {
        const updated = updateAttentionPreferences(this.attentionSql(), body, at);
        enqueueAttentionEvaluation(this.attentionSql(), "attention_preferences_changed", at, true);
        return updated;
      });
      await this.scheduleAttentionAlarm(at);
      return json({ preferences, control: readAttentionControl(this.attentionSql()) });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Invalid attention preferences", code: "invalid_attention_preferences" }, 400);
    }
  }

  private async subscriptionRequest(request: Request): Promise<Response> {
    if (request.method === "GET") {
      return json({
        vapidPublicKey: this.attentionEnv.VAPID_PUBLIC_KEY ?? null,
        configured: Boolean(this.attentionEnv.VAPID_PUBLIC_KEY && this.attentionEnv.VAPID_PRIVATE_JWK && this.attentionEnv.VAPID_SUBJECT),
        subscriptions: listPushSubscriptions(this.attentionSql()).map(({ p256dh: _p256dh, auth: _auth, ...subscription }) => {
          void _p256dh;
          void _auth;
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
        await this.scheduleAttentionAlarm(at);
        const { p256dh: _p256dh, auth: _auth, ...safe } = subscription;
        void _p256dh;
        void _auth;
        return json({ subscription: safe, vapidPublicKey: this.attentionEnv.VAPID_PUBLIC_KEY ?? null }, 201);
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Invalid push subscription", code: "invalid_push_subscription" }, 400);
      }
    }

    if (request.method === "DELETE") {
      try {
        const body = await request.json() as { subscriptionId?: unknown };
        if (typeof body.subscriptionId !== "string") {
          return json({ error: "subscriptionId is required", code: "invalid_push_subscription" }, 400);
        }
        const subscriptionId = body.subscriptionId;
        const removed = this.attentionState.storage.transactionSync(() =>
          deletePushSubscription(this.attentionSql(), subscriptionId, new Date().toISOString()),
        );
        await this.scheduleAttentionAlarm();
        return removed
          ? new Response(null, { status: 204 })
          : json({ error: "Push subscription not found", code: "push_subscription_not_found" }, 404);
      } catch {
        return json({ error: "Invalid push subscription request", code: "invalid_push_subscription" }, 400);
      }
    }

    return json({ error: "Method not allowed" }, 405);
  }
}
