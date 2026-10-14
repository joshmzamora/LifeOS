/**
 * Authoritative SQLite Durable Object; maintain revisions, migrations and retired notification alarms.
 * See root AGENTS.md and docs/RUNTIME_DATA_FLOW.md for cross-file invariants.
 */
import type { AppliedChangeSet } from "@lifeos/commands";
import type { EntityType, Event, LifeOSSnapshot, Routine, Task, WorkSession } from "@lifeos/core";
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import { DurableObject } from "cloudflare:workers";
import * as webpush from "web-push";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  EMPTY_NOTIFICATION_COORDINATOR_STATE,
  NotificationAlarmRunGuard,
  MAX_PUSH_INSTALLATIONS,
  canInstallationSyncTimeZone,
  canRegisterPushInstallation,
  mergeNotificationAlarmResult,
  nextNotificationAlarm,
  notificationDeliveryPolicy,
  normalizeNotificationPreferences,
  normalizeStoredNotificationPreferences,
  processNotificationAlarm,
  queueTestNotification,
  reconcileNotificationState,
  removePushInstallation,
  isTestNotificationCoolingDown,
  releaseNotificationClaimsForProcessing,
  stampDueNotificationIssuance,
  upsertPushSubscription,
  withNextAlarmHealth,
  type NotificationCoordinatorState,
  type NotificationPreferences,
  type StoredPushSubscription,
} from "../lib/notifications/notification-coordinator";
import { publicNotificationCoordinatorState } from "../lib/notifications/notification-coordination-response";
import {
  sanitizeStoredWebPushSubscriptions,
  validateWebPushSubscription,
} from "../lib/notifications/web-push-subscription-validation";
import { handlePlanningRequest } from "../server/planning";
import {
  handleApplyLifeChangeProposalRequest,
  handleCreateLifeChangeProposalRequest,
  handleUndoChangeSetRequest,
  type LifeChangeProposalStore,
  type StoredLifeChangeProposal,
} from "../server/life-change-proposals";

interface EntityRow extends Record<string, SqlStorageValue> {
  entity_type: EntityType;
  payload: string;
}

interface PayloadRow extends Record<string, SqlStorageValue> {
  payload: string;
}

interface RevisionRow extends Record<string, SqlStorageValue> {
  value: string;
}

interface NotificationEnv {
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function boundedString(value: unknown, maximum: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= maximum ? normalized : undefined;
}

export class LifeOSUser extends DurableObject<CloudflareEnv> implements LifeChangeProposalStore {
  // Keep legacy reminder records readable, but never allow their scheduled delivery.
  private readonly notificationsRetired: boolean = true;
  private readonly notificationAlarmRunGuard = new NotificationAlarmRunGuard();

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

      CREATE TABLE IF NOT EXISTS work_sessions (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        status TEXT NOT NULL,
        planned_start TEXT NOT NULL,
        planned_end TEXT NOT NULL,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS work_sessions_task_id ON work_sessions (task_id);
      CREATE INDEX IF NOT EXISTS work_sessions_planned_start ON work_sessions (planned_start);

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

      CREATE TABLE IF NOT EXISTS life_change_proposals (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        base_revision INTEGER NOT NULL,
        payload TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS change_sets (
        id TEXT PRIMARY KEY,
        proposal_id TEXT NOT NULL,
        payload TEXT NOT NULL,
        applied_at TEXT NOT NULL,
        undone_at TEXT
      );

      INSERT OR IGNORE INTO metadata (key, value) VALUES ('schema_version', '2');
      INSERT OR IGNORE INTO metadata (key, value) VALUES ('workspace_revision', '0');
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

    if (request.method === "POST" && url.pathname === "/commands/proposals") {
      return handleCreateLifeChangeProposalRequest(request, this);
    }

    if (request.method === "POST" && url.pathname === "/notification-coordination") {
      await this.ctx.storage.deleteAlarm();
      return json({ error: "LifeOS notifications have been removed." }, 410);
    }

    const applyProposal = /^\/proposals\/([^/]+)\/apply$/.exec(url.pathname);
    if (request.method === "POST" && applyProposal) {
      const response = await handleApplyLifeChangeProposalRequest(request, decodeURIComponent(applyProposal[1]), this);
      return response;
    }

    const undoChangeSet = /^\/change-sets\/([^/]+)\/undo$/.exec(url.pathname);
    if (request.method === "POST" && undoChangeSet) {
      const response = await handleUndoChangeSetRequest(request, decodeURIComponent(undoChangeSet[1]), this);
      return response;
    }

    return json({ error: "Not found" }, 404);
  }

  getSnapshot(): LifeOSSnapshot {
    const snapshot: LifeOSSnapshot = {
      ...EMPTY_SNAPSHOT,
      events: [],
      tasks: [],
      routines: [],
      workSessions: [],
    };
    const rows = this.ctx.storage.sql.exec<EntityRow>(
      "SELECT entity_type, payload FROM entities ORDER BY updated_at ASC",
    );

    for (const row of rows) {
      if (row.entity_type === "event") snapshot.events.push(JSON.parse(row.payload) as Event);
      if (row.entity_type === "task") snapshot.tasks.push(JSON.parse(row.payload) as Task);
      if (row.entity_type === "routine") snapshot.routines.push(JSON.parse(row.payload) as Routine);
    }

    const sessionRows = this.ctx.storage.sql.exec<PayloadRow>(
      "SELECT payload FROM work_sessions ORDER BY planned_start ASC, id ASC",
    );
    for (const row of sessionRows) {
      snapshot.workSessions.push(JSON.parse(row.payload) as WorkSession);
    }

    return snapshot;
  }

  getWorkspaceRevision(): number {
    const rows = this.ctx.storage.sql.exec<RevisionRow>(
      "SELECT value FROM metadata WHERE key = 'workspace_revision' LIMIT 1",
    );
    for (const row of rows) {
      const revision = Number(row.value);
      return Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
    }
    return 0;
  }

  protected setWorkspaceRevision(revision: number): void {
    this.ctx.storage.sql.exec(
      `INSERT INTO metadata (key, value) VALUES ('workspace_revision', ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      String(revision),
    );
  }

  protected persistTaskSnapshot(): void {}

  getLifeChangeProposal(id: string): StoredLifeChangeProposal | undefined {
    const rows = this.ctx.storage.sql.exec<PayloadRow>(
      "SELECT payload FROM life_change_proposals WHERE id = ? LIMIT 1",
      id,
    );
    for (const row of rows) {
      try {
        return JSON.parse(row.payload) as StoredLifeChangeProposal;
      } catch {
        return undefined;
      }
    }
    return undefined;
  }

  saveLifeChangeProposal(record: StoredLifeChangeProposal): void {
    this.ctx.storage.sql.exec(
      `INSERT INTO life_change_proposals
       (id, status, base_revision, payload, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         status = excluded.status,
         base_revision = excluded.base_revision,
         payload = excluded.payload,
         updated_at = excluded.updated_at`,
      record.proposal.id,
      record.proposal.status,
      record.proposal.baseline.workspaceRevision,
      JSON.stringify(record),
      record.proposal.createdAt,
      record.proposal.createdAt,
    );
  }

  commitLifeChangeProposal(
    record: StoredLifeChangeProposal,
    changeSet: AppliedChangeSet,
  ): boolean {
    const committed = this.ctx.storage.transactionSync(() => {
      if (this.getWorkspaceRevision() !== changeSet.revisionBefore) return false;
      for (const change of changeSet.changes) {
        const currentPayload = this.getEntityPayload(change.entityType, change.entityId);
        const expected = change.before === null ? undefined : JSON.stringify(change.before);
        if (currentPayload !== expected) return false;
      }

      for (const change of changeSet.changes) {
        if (change.after) this.upsertEntity(change.entityType, change.after);
        else this.deleteEntity(change.entityType, change.entityId);
      }
      this.ctx.storage.sql.exec(
        `INSERT INTO change_sets (id, proposal_id, payload, applied_at, undone_at)
         VALUES (?, ?, ?, ?, NULL)`,
        changeSet.id,
        changeSet.proposalId,
        JSON.stringify(changeSet),
        changeSet.appliedAt,
      );
      this.ctx.storage.sql.exec(
        `UPDATE life_change_proposals
         SET status = ?, payload = ?, updated_at = ?
         WHERE id = ?`,
        record.proposal.status,
        JSON.stringify(record),
        changeSet.appliedAt,
        record.proposal.id,
      );
      this.ctx.storage.sql.exec(
        `INSERT INTO audit_history
         (id, occurred_at, actor, action, entity_type, entity_id, payload)
         VALUES (?, ?, 'user', 'apply_proposal', NULL, NULL, ?)`,
        crypto.randomUUID(),
        changeSet.appliedAt,
        JSON.stringify(changeSet),
      );
      this.setWorkspaceRevision(changeSet.revisionAfter);
      if (changeSet.changes.some(change => change.entityType === "task")) this.persistTaskSnapshot();
      return true;
    });
    return committed;
  }

  getChangeSet(id: string): AppliedChangeSet | undefined {
    const rows = this.ctx.storage.sql.exec<PayloadRow>(
      "SELECT payload FROM change_sets WHERE id = ? LIMIT 1",
      id,
    );
    for (const row of rows) {
      try {
        return JSON.parse(row.payload) as AppliedChangeSet;
      } catch {
        return undefined;
      }
    }
    return undefined;
  }

  commitUndo(changeSet: AppliedChangeSet, undoneAt: string): number | undefined {
    const revision = this.ctx.storage.transactionSync(() => {
      for (const change of changeSet.changes) {
        const currentPayload = this.getEntityPayload(change.entityType, change.entityId);
        const expected = change.after === null ? undefined : JSON.stringify(change.after);
        if (currentPayload !== expected) return undefined;
      }

      const currentRevision = this.getWorkspaceRevision();
      const nextRevision = currentRevision + 1;
      const undoneChangeSet: AppliedChangeSet = { ...changeSet, undoneAt };
      const proposalRecord = this.getLifeChangeProposal(changeSet.proposalId);

      for (const change of [...changeSet.changes].reverse()) {
        if (change.before) this.upsertEntity(change.entityType, change.before);
        else this.deleteEntity(change.entityType, change.entityId);
      }
      this.ctx.storage.sql.exec(
        "UPDATE change_sets SET payload = ?, undone_at = ? WHERE id = ?",
        JSON.stringify(undoneChangeSet),
        undoneAt,
        changeSet.id,
      );
      if (proposalRecord) {
        const undoneProposal: StoredLifeChangeProposal = {
          ...proposalRecord,
          proposal: { ...proposalRecord.proposal, status: "undone" },
        };
        this.ctx.storage.sql.exec(
          `UPDATE life_change_proposals
           SET status = 'undone', payload = ?, updated_at = ?
           WHERE id = ?`,
          JSON.stringify(undoneProposal),
          undoneAt,
          changeSet.proposalId,
        );
      }
      this.ctx.storage.sql.exec(
        `INSERT INTO audit_history
         (id, occurred_at, actor, action, entity_type, entity_id, payload)
         VALUES (?, ?, 'user', 'undo_change_set', NULL, NULL, ?)`,
        crypto.randomUUID(),
        undoneAt,
        JSON.stringify(undoneChangeSet),
      );
      this.setWorkspaceRevision(nextRevision);
      if (changeSet.changes.some(change => change.entityType === "task")) this.persistTaskSnapshot();
      return nextRevision;
    });
    return revision;
  }

  protected upsertEntity(
    entityType: EntityType,
    entity: Event | Task | Routine | WorkSession,
  ): void {
    if (entityType === "workSession") {
      const session = entity as WorkSession;
      this.ctx.storage.sql.exec(
        `INSERT INTO work_sessions
         (id, task_id, status, planned_start, planned_end, payload, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           task_id = excluded.task_id,
           status = excluded.status,
           planned_start = excluded.planned_start,
           planned_end = excluded.planned_end,
           payload = excluded.payload,
           updated_at = excluded.updated_at`,
        session.id,
        session.taskId,
        session.status,
        session.plannedStart,
        session.plannedEnd,
        JSON.stringify(session),
        session.updatedAt,
      );
      return;
    }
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

  private getEntityPayload(entityType: EntityType, entityId: string): string | undefined {
    const query = entityType === "workSession"
      ? "SELECT payload FROM work_sessions WHERE id = ? LIMIT 1"
      : "SELECT payload FROM entities WHERE entity_type = ? AND id = ? LIMIT 1";
    const rows = entityType === "workSession"
      ? this.ctx.storage.sql.exec<PayloadRow>(query, entityId)
      : this.ctx.storage.sql.exec<PayloadRow>(query, entityType, entityId);
    for (const row of rows) return row.payload;
    return undefined;
  }

  protected deleteEntity(entityType: EntityType, entityId: string): void {
    if (entityType === "workSession") {
      this.ctx.storage.sql.exec("DELETE FROM work_sessions WHERE id = ?", entityId);
      return;
    }
    this.ctx.storage.sql.exec(
      "DELETE FROM entities WHERE entity_type = ? AND id = ?",
      entityType,
      entityId,
    );
  }

  private notificationEnv(): NotificationEnv {
    return this.env as CloudflareEnv & NotificationEnv;
  }

  private getNotificationState(): NotificationCoordinatorState {
    const rows = this.ctx.storage.sql.exec<PayloadRow>(
      "SELECT payload FROM system_state WHERE namespace = 'reminders' LIMIT 1",
    );
    for (const row of rows) {
      try {
        const parsed = JSON.parse(row.payload) as Partial<NotificationCoordinatorState>;
        return {
          preferences: {
            ...normalizeStoredNotificationPreferences(parsed.preferences),
            enabled: false,
            morningBriefingEnabled: false,
            eveningBriefingEnabled: false,
          },
          subscriptions: [],
          deliveries: [],
          health: parsed.health && typeof parsed.health === "object"
            ? { ...parsed.health, consecutiveFailures: parsed.health.consecutiveFailures ?? 0 }
            : { consecutiveFailures: 0 },
          reconciledAt: parsed.reconciledAt,
          revision: typeof parsed.revision === "number" && Number.isSafeInteger(parsed.revision)
            ? Math.max(0, parsed.revision)
            : 0,
        };
      } catch {
        return EMPTY_NOTIFICATION_COORDINATOR_STATE;
      }
    }
    return EMPTY_NOTIFICATION_COORDINATOR_STATE;
  }

  private saveNotificationState(state: NotificationCoordinatorState, now: string): NotificationCoordinatorState {
    const currentRevision = this.getNotificationState().revision ?? 0;
    const saved = {
      ...state,
      revision: Math.max(currentRevision, state.revision ?? 0) + 1,
    };
    this.ctx.storage.sql.exec(
      `INSERT INTO system_state (namespace, payload, updated_at)
       VALUES ('reminders', ?, ?)
       ON CONFLICT (namespace) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
      JSON.stringify(saved),
      now,
    );
    return saved;
  }

  private async persistNotificationCoordination(
    state: NotificationCoordinatorState,
    now: string,
  ): Promise<NotificationCoordinatorState> {
    const env = this.notificationEnv();
    if (
      !state.preferences.enabled ||
      state.subscriptions.length === 0 ||
      !env.VAPID_PUBLIC_KEY ||
      !env.VAPID_PRIVATE_KEY ||
      !env.VAPID_SUBJECT
    ) {
      await this.ctx.storage.deleteAlarm();
      const stopped = withNextAlarmHealth(state, undefined);
      return this.saveNotificationState(stopped, now);
    }
    const next = nextNotificationAlarm(state);
    if (next === undefined) {
      await this.ctx.storage.deleteAlarm();
      const idle = withNextAlarmHealth(state, undefined);
      return this.saveNotificationState(idle, now);
    }
    const scheduled = Math.max(Date.now() + 1_000, next);
    await this.ctx.storage.setAlarm(scheduled);
    const active = withNextAlarmHealth(state, scheduled);
    return this.saveNotificationState(active, now);
  }

  protected async reconcileNotificationCoordination(): Promise<NotificationCoordinatorState> {
    const now = new Date().toISOString();
    const state = reconcileNotificationState(this.getSnapshot(), this.getNotificationState(), now);
    return this.persistNotificationCoordination(state, now);
  }

  protected async recordNotificationReconciliationFailure(error: unknown): Promise<void> {
    const now = new Date().toISOString();
    const retryAt = Date.now() + 30_000;
    const current = this.getNotificationState();
    const message = error instanceof Error ? error.message : "Background reminder reconciliation failed.";
    const degraded = this.saveNotificationState({
      ...current,
      health: {
        ...current.health,
        lastFailureAt: now,
        lastError: message,
        consecutiveFailures: (current.health.consecutiveFailures ?? 0) + 1,
        nextAlarmAt: new Date(retryAt).toISOString(),
      },
    }, now);
    try {
      await this.ctx.storage.setAlarm(retryAt);
    } catch (scheduleError) {
      const scheduleMessage = scheduleError instanceof Error
        ? scheduleError.message
        : "The retry alarm could not be scheduled.";
      this.saveNotificationState({
        ...degraded,
        health: {
          ...degraded.health,
          lastError: `${message} Retry scheduling also failed: ${scheduleMessage}`,
          nextAlarmAt: undefined,
        },
      }, now);
      throw scheduleError;
    }
  }

  private normalizedPreferences(value: unknown): NotificationPreferences {
    return normalizeNotificationPreferences(value, DEFAULT_NOTIFICATION_PREFERENCES);
  }

  private notificationResponse(
    state: NotificationCoordinatorState,
    currentInstallationId?: string,
  ): Response {
    const env = this.notificationEnv();
    const configured = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT);
    return json({
      configured,
      ...(env.VAPID_PUBLIC_KEY ? { publicKey: env.VAPID_PUBLIC_KEY } : {}),
      operational: configured && state.preferences.enabled && state.subscriptions.length > 0,
      state: publicNotificationCoordinatorState(state, currentInstallationId),
    });
  }

  private async handleNotificationCoordination(request: Request): Promise<Response> {
    let body: Record<string, unknown>;
    try {
      body = await request.json() as Record<string, unknown>;
    } catch {
      return json({ error: "Notification request must be valid JSON." }, 400);
    }
    const action = body.action;
    let responseInstallationId = boundedString(body.installationId, 128);
    let state = this.getNotificationState();
    const now = new Date().toISOString();
    if (action === "get") {
      if (
        typeof body.timeZone === "string"
        && canInstallationSyncTimeZone(state, responseInstallationId)
      ) {
        state = {
          ...state,
          preferences: this.normalizedPreferences({ ...state.preferences, timeZone: body.timeZone }),
        };
      }
      state = reconcileNotificationState(this.getSnapshot(), state, now);
      state = await this.persistNotificationCoordination(state, now);
      return this.notificationResponse(state, responseInstallationId);
    }
    if (action === "preferences") {
      state = { ...state, preferences: this.normalizedPreferences(body.preferences) };
    } else if (action === "subscribe") {
      const input = body.subscription as Partial<StoredPushSubscription> | undefined;
      const validated = validateWebPushSubscription(input);
      const installationId = input?.installationId === undefined
        ? undefined
        : boundedString(input.installationId, 128);
      if (!validated.ok) {
        return json({ code: validated.code, error: validated.message }, 400);
      }
      if (!input || (input.installationId !== undefined && !installationId)) {
        return json({ code: "invalid_installation", error: "A valid browser installation identifier is required." }, 400);
      }
      const { endpoint, expirationTime, keys } = validated.value;
      const existing = state.subscriptions.find((item) =>
        item.endpoint === endpoint || (installationId && item.installationId === installationId));
      if (!canRegisterPushInstallation(state.subscriptions, endpoint, installationId)) {
        return json({
          code: "installation_limit",
          error: `LifeOS supports up to ${MAX_PUSH_INSTALLATIONS} connected installations for this workspace. Disconnect one before adding another.`,
        }, 429);
      }
      const subscription: StoredPushSubscription = {
        id: existing?.id ?? crypto.randomUUID(),
        installationId: installationId ?? existing?.installationId,
        endpoint,
        expirationTime,
        keys,
        userAgent: boundedString(input.userAgent, 512),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      state = {
        ...state,
        preferences: this.normalizedPreferences(body.preferences ?? { ...state.preferences, enabled: true }),
        subscriptions: upsertPushSubscription(state.subscriptions, subscription),
      };
      responseInstallationId ??= installationId;
    } else if (action === "unsubscribe") {
      const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
      const installationId = responseInstallationId ?? "";
      state = removePushInstallation(state, endpoint, installationId);
    } else if (action === "test") {
      const env = this.notificationEnv();
      if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) {
        return json({ error: "Background delivery is not configured on this Worker." }, 503);
      }
      if (!state.preferences.enabled || state.subscriptions.length === 0) {
        return json({ error: "Enable notifications on this installed app before sending a test." }, 409);
      }
      if (isTestNotificationCoolingDown(state, now)) {
        return json({ error: "A test notification was already queued recently. Wait a minute before trying again." }, 429);
      }
      state = queueTestNotification(state, now, crypto.randomUUID());
    } else if (action !== "reconcile") {
      return json({ error: "Unknown notification coordination action." }, 400);
    }
    state = reconcileNotificationState(this.getSnapshot(), state, now);
    state = await this.persistNotificationCoordination(state, now);
    return this.notificationResponse(state, responseInstallationId);
  }

  async alarm(alarmInfo?: { retryCount: number; isRetry: boolean }): Promise<void> {
    // Retired feature: existing Durable Object alarms must never send a push.
    if (this.notificationsRetired) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    if (!this.notificationAlarmRunGuard.tryStart()) {
      await this.ctx.storage.setAlarm(Date.now() + 30_000);
      return;
    }
    try {
      const env = this.notificationEnv();
      const snapshot = this.getSnapshot();
      const now = new Date().toISOString();
      const storedState = this.getNotificationState();
      let baseline = reconcileNotificationState(snapshot, storedState, now);
      let state = baseline;
      if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT || !state.preferences.enabled) {
        await this.persistNotificationCoordination(state, now);
        return;
      }
      const prepared = stampDueNotificationIssuance(baseline, now);
      if (prepared !== baseline) {
        baseline = await this.persistNotificationCoordination(prepared, now);
        state = releaseNotificationClaimsForProcessing(baseline, now);
      }
      const baselineRevision = baseline.revision ?? 0;
      webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
      state = await processNotificationAlarm({
        snapshot,
        state,
        now,
        send: async (subscription, payload) => {
          const validForSeconds = (Date.parse(payload.data.validUntil) - Date.now()) / 1_000;
          const policy = notificationDeliveryPolicy(payload.data.kind, validForSeconds);
          await webpush.sendNotification(
            { endpoint: subscription.endpoint, expirationTime: subscription.expirationTime, keys: subscription.keys },
            JSON.stringify(payload),
            { TTL: policy.ttlSeconds, urgency: policy.urgency, timeout: 8_000 },
          );
        },
      });
      const finishedAt = new Date().toISOString();
      const latest = this.getNotificationState();
      if ((latest.revision ?? 0) !== baselineRevision) {
        state = mergeNotificationAlarmResult(baseline, state, latest);
      }
      state = reconcileNotificationState(this.getSnapshot(), state, finishedAt);
      await this.persistNotificationCoordination(state, finishedAt);
    } catch (error) {
      console.error("LifeOS notification alarm failed", error);
      if ((alarmInfo?.retryCount ?? 0) < 5) throw error;
      const retryAt = Date.now() + 5 * 60_000;
      const now = new Date().toISOString();
      const state = this.getNotificationState();
      const recovered: NotificationCoordinatorState = {
        ...state,
        health: {
          ...state.health,
          lastFailureAt: now,
          lastError: error instanceof Error ? error.message : "Background coordination failed.",
          consecutiveFailures: (state.health.consecutiveFailures ?? 0) + 1,
          nextAlarmAt: new Date(retryAt).toISOString(),
        },
      };
      this.saveNotificationState(recovered, now);
      await this.ctx.storage.setAlarm(retryAt);
    } finally {
      this.notificationAlarmRunGuard.finish();
    }
  }

}
