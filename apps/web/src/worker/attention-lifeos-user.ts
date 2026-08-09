import type { EntityType, LifeOSEntity } from "@lifeos/core";
import { DurableObject } from "cloudflare:workers";
import {
  OWNER_SCHEME,
  OWNER_SCHEME_HEADER,
  OWNER_SUBJECT_HEADER,
} from "../server/lifeos-routing";
import {
  hasInProgressActiveBlock,
  planningStatusView,
} from "./automatic-replanning";
import {
  applyAttentionAction,
  attentionProjectionChanged,
  attentionStatusResponse,
  deletePushSubscription,
  enqueueAttentionEvaluation,
  listPushSubscriptions,
  nextAttentionWakeAt,
  processPendingAttention,
  readAttentionControl,
  readAttentionPreferences,
  updateAttentionPreferences,
  upsertPushSubscription,
} from "./attention/orchestration";
import { processUnifiedAlarm } from "./attention/alarm";
import type { PushRuntimeEnv } from "./attention/push";
import { LifeOSUser as BaseLifeOSUser } from "./lifeos-user";
import type { SchedulerStorage } from "./plan-orchestration";
import type { SqlExecutorLike } from "./schema";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

interface MetadataRow extends Record<string, SqlScalar> {
  key: string;
  value: string;
}

interface EntityRow extends Record<string, SqlScalar> {
  payload: string;
}

interface DataMutationInput {
  entityType?: unknown;
  entity?: unknown;
  id?: unknown;
}

interface ExecutionMutationResponse {
  idempotent?: unknown;
}

interface ProposalMutationInput {
  action?: unknown;
}

interface ProposalMutationResponse {
  idempotent?: unknown;
}

interface OwnerIdentity {
  scheme: string;
  subject: string;
}

const ATTENTION_ENTITY_TYPES = new Set<EntityType>(["task", "event", "project", "constraint"]);

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function earliest(values: Array<string | undefined>): string | undefined {
  return values.filter((value): value is string => Boolean(value)).sort()[0];
}

function parseEntityType(value: unknown): EntityType | null {
  return typeof value === "string" && ATTENTION_ENTITY_TYPES.has(value as EntityType)
    ? value as EntityType
    : null;
}

export class LifeOSUser extends BaseLifeOSUser {
  private readonly attentionState: DurableObjectState;
  private readonly attentionEnv: CloudflareEnv;

  constructor(state: DurableObjectState, env: CloudflareEnv) {
    super(state, env);
    this.attentionState = state;
    this.attentionEnv = env;
  }

  private sql(): SqlExecutorLike {
    return this.attentionState.storage.sql as unknown as SqlExecutorLike;
  }

  private storage(): SchedulerStorage {
    return {
      sql: this.sql(),
      transaction: <T>(callback: () => T) => this.attentionState.storage.transactionSync(callback),
    };
  }

  private ownerFromRequest(request: Request): OwnerIdentity | null {
    const scheme = request.headers.get(OWNER_SCHEME_HEADER);
    const subject = request.headers.get(OWNER_SUBJECT_HEADER);
    return scheme === OWNER_SCHEME && subject ? { scheme, subject } : null;
  }

  private metadataValue(key: string): string | null {
    return this.sql().exec<MetadataRow>("SELECT key, value FROM metadata WHERE key = ?", key).toArray()[0]?.value ?? null;
  }

  private putMetadata(key: string, value: string): void {
    this.sql().exec(
      "INSERT INTO metadata (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      key,
      value,
    );
  }

  private ensureAttentionOwner(request: Request): Response | null {
    const owner = this.ownerFromRequest(request);
    if (!owner) return json({ error: "Authenticated owner context is required" }, 401);

    const outcome = this.attentionState.storage.transactionSync(() => {
      const scheme = this.metadataValue("owner_scheme");
      const subject = this.metadataValue("owner_subject");
      if (scheme || subject) return scheme === owner.scheme && subject === owner.subject ? "ok" : "mismatch";
      this.putMetadata("owner_scheme", owner.scheme);
      this.putMetadata("owner_subject", owner.subject);
      this.putMetadata("owner_claimed_at", new Date().toISOString());
      return "claimed";
    });
    return outcome === "mismatch" ? json({ error: "LifeOS owner mismatch" }, 403) : null;
  }

  private bootstrapAttention(at: string): void {
    this.attentionState.storage.transactionSync(() => {
      const control = readAttentionControl(this.sql());
      if (control.attentionStateVersion === 0 && !control.pending && !control.lastEvaluatedAt) {
        enqueueAttentionEvaluation(this.sql(), "attention_bootstrap", at, true);
      }
    });
  }

  private async scheduleUnifiedAlarm(at = new Date().toISOString()): Promise<void> {
    const planning = planningStatusView(this.sql());
    let planningWake = planning.pending?.notBefore;
    if (
      planningWake &&
      Date.parse(planningWake) <= Date.parse(at) &&
      hasInProgressActiveBlock(this.sql())
    ) {
      planningWake = undefined;
    }
    const next = earliest([planningWake, nextAttentionWakeAt(this.sql(), at)]);
    if (!next) {
      await this.attentionState.storage.deleteAlarm();
      return;
    }
    await this.attentionState.storage.setAlarm(Math.max(Date.parse(next), Date.parse(at) + 1));
  }

  private readEntity(entityType: EntityType, id: string): LifeOSEntity | null {
    const row = this.sql().exec<EntityRow>(
      "SELECT payload FROM entities WHERE entity_type = ? AND id = ? LIMIT 1",
      entityType,
      id,
    ).toArray()[0];
    return row ? JSON.parse(row.payload) as LifeOSEntity : null;
  }

  private enqueueAttention(reason: string, at: string, immediate = false): void {
    this.attentionState.storage.transactionSync(() => {
      enqueueAttentionEvaluation(this.sql(), reason, at, immediate);
    });
  }

  private async handleAttentionEndpoint(request: Request, url: URL): Promise<Response> {
    const ownerError = this.ensureAttentionOwner(request);
    if (ownerError) return ownerError;
    const at = new Date().toISOString();

    if (url.pathname === "/attention") {
      if (request.method === "GET") {
        processPendingAttention(this.storage(), at);
        await this.scheduleUnifiedAlarm(at);
        return json(attentionStatusResponse(this.sql()));
      }
      if (request.method === "POST") {
        try {
          const body = await request.json();
          const item = this.attentionState.storage.transactionSync(() => applyAttentionAction(this.sql(), body, at));
          await this.scheduleUnifiedAlarm(at);
          return json({ item });
        } catch (error) {
          if (error instanceof TypeError) return json({ error: error.message, code: "invalid_attention_action" }, 400);
          if (error instanceof RangeError) return json({ error: error.message, code: "attention_not_found" }, 404);
          console.error("LifeOS attention action failed", error);
          return json({ error: "Attention action failed" }, 500);
        }
      }
      return json({ error: "Method not allowed" }, 405);
    }

    if (url.pathname === "/attention/preferences") {
      if (request.method === "GET") return json({ preferences: readAttentionPreferences(this.sql()) });
      if (request.method === "PUT") {
        try {
          const body = await request.json();
          let preferences = readAttentionPreferences(this.sql());
          this.attentionState.storage.transactionSync(() => {
            preferences = updateAttentionPreferences(this.sql(), body, at);
            enqueueAttentionEvaluation(this.sql(), "attention_preferences_changed", at, true);
          });
          await this.scheduleUnifiedAlarm(at);
          return json({ preferences });
        } catch (error) {
          if (error instanceof TypeError) return json({ error: error.message, code: "invalid_attention_preferences" }, 400);
          console.error("LifeOS attention preferences update failed", error);
          return json({ error: "Attention preferences update failed" }, 500);
        }
      }
      return json({ error: "Method not allowed" }, 405);
    }

    if (url.pathname === "/attention/push-subscriptions") {
      if (request.method === "GET") {
        return json({
          subscriptions: listPushSubscriptions(this.sql()),
          vapidPublicKey: this.attentionEnv.VAPID_PUBLIC_KEY ?? null,
          configured: Boolean(
            this.attentionEnv.VAPID_PUBLIC_KEY &&
            this.attentionEnv.VAPID_PRIVATE_JWK &&
            this.attentionEnv.VAPID_SUBJECT
          ),
        });
      }
      if (request.method === "POST") {
        try {
          const body = await request.json();
          let subscription = listPushSubscriptions(this.sql())[0];
          this.attentionState.storage.transactionSync(() => {
            subscription = upsertPushSubscription(this.sql(), body, at);
            enqueueAttentionEvaluation(this.sql(), "push_subscription_changed", at, true);
          });
          await this.scheduleUnifiedAlarm(at);
          return json({ subscription }, 201);
        } catch (error) {
          if (error instanceof TypeError) return json({ error: error.message, code: "invalid_push_subscription" }, 400);
          console.error("LifeOS push subscription update failed", error);
          return json({ error: "Push subscription update failed" }, 500);
        }
      }
      if (request.method === "DELETE") {
        try {
          const body = await request.json() as { subscriptionId?: unknown };
          if (typeof body.subscriptionId !== "string") {
            return json({ error: "subscriptionId is required", code: "invalid_push_subscription" }, 400);
          }
          const deleted = this.attentionState.storage.transactionSync(() =>
            deletePushSubscription(this.sql(), body.subscriptionId as string, at),
          );
          if (!deleted) return json({ error: "Push subscription was not found", code: "push_subscription_not_found" }, 404);
          await this.scheduleUnifiedAlarm(at);
          return new Response(null, { status: 204 });
        } catch (error) {
          if (error instanceof SyntaxError) return json({ error: "Invalid JSON", code: "invalid_json" }, 400);
          console.error("LifeOS push subscription removal failed", error);
          return json({ error: "Push subscription removal failed" }, 500);
        }
      }
      return json({ error: "Method not allowed" }, 405);
    }

    return json({ error: "Not found" }, 404);
  }

  override async alarm(): Promise<void> {
    const now = new Date().toISOString();
    try {
      const result = await processUnifiedAlarm(
        this.storage(),
        this.attentionEnv as PushRuntimeEnv,
        now,
      );
      await this.scheduleUnifiedAlarm(now);
      if (result.nextAlarmAt && Date.parse(result.nextAlarmAt) > Date.parse(now)) {
        const current = await this.attentionState.storage.getAlarm();
        if (current === null || Date.parse(result.nextAlarmAt) < current) {
          await this.attentionState.storage.setAlarm(Date.parse(result.nextAlarmAt));
        }
      }
    } catch (error) {
      console.error("LifeOS unified attention alarm failed", error);
      await this.scheduleUnifiedAlarm(now);
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const at = new Date().toISOString();
    const attentionPath = url.pathname === "/attention" || url.pathname === "/attention/preferences" || url.pathname === "/attention/push-subscriptions";

    if (attentionPath) {
      this.bootstrapAttention(at);
      return this.handleAttentionEndpoint(request, url);
    }

    const shouldBootstrap = !url.pathname.startsWith("/migration/claim") && !url.pathname.startsWith("/migration/finalize");
    if (shouldBootstrap) this.bootstrapAttention(at);

    let dataReference: { entityType: EntityType; id: string; before: LifeOSEntity | null } | null = null;
    let executionMutation = false;
    let proposalApply = false;
    const beforeRevision = planningStatusView(this.sql()).publishedRevision;

    if (url.pathname === "/data" && (request.method === "PUT" || request.method === "DELETE")) {
      try {
        const body = await request.clone().json() as DataMutationInput;
        const entityType = parseEntityType(body.entityType);
        const id = request.method === "PUT"
          ? body.entity && typeof body.entity === "object" && !Array.isArray(body.entity)
            ? (body.entity as { id?: unknown }).id
            : undefined
          : body.id;
        if (entityType && typeof id === "string") {
          dataReference = { entityType, id, before: this.readEntity(entityType, id) };
        }
      } catch {
        // The base Durable Object owns request validation.
      }
    }
    if (url.pathname === "/execution" && request.method === "POST") executionMutation = true;
    if (url.pathname === "/ai/proposals" && request.method === "POST") {
      try {
        const body = await request.clone().json() as ProposalMutationInput;
        proposalApply = body.action === "apply";
      } catch {
        proposalApply = false;
      }
    }

    const response = await super.fetch(request);
    if (!response.ok) {
      if (shouldBootstrap) await this.scheduleUnifiedAlarm(at);
      return response;
    }

    let attentionEnqueued = false;
    if (dataReference) {
      const after = this.readEntity(dataReference.entityType, dataReference.id);
      if (attentionProjectionChanged(dataReference.entityType, dataReference.before, after)) {
        this.enqueueAttention(`${dataReference.entityType}_attention_changed`, at);
        attentionEnqueued = true;
      }
    }

    if (executionMutation) {
      try {
        const result = await response.clone().json() as ExecutionMutationResponse;
        if (result.idempotent === false) {
          this.enqueueAttention("execution_changed", at, true);
          attentionEnqueued = true;
        }
      } catch {
        // A successful non-JSON response is left to the base route contract.
      }
    }

    if (proposalApply) {
      try {
        const result = await response.clone().json() as ProposalMutationResponse;
        if (result.idempotent === false) {
          this.enqueueAttention("ai_proposal_applied", at, true);
          attentionEnqueued = true;
        }
      } catch {
        // The base proposal route owns response validation.
      }
    }

    const afterRevision = planningStatusView(this.sql()).publishedRevision;
    if (afterRevision > beforeRevision) {
      this.enqueueAttention("plan_published", at, true);
      attentionEnqueued = true;
    }

    if (url.pathname === "/migration/import" && request.method === "POST") {
      this.enqueueAttention("legacy_import", at, true);
      attentionEnqueued = true;
    }

    if (shouldBootstrap || attentionEnqueued) await this.scheduleUnifiedAlarm(at);
    return response;
  }
}
