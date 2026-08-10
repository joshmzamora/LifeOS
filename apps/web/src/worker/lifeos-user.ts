import type { AppliedChangeSet } from "@lifeos/commands";
import type { EntityType, Event, LifeOSSnapshot, Routine, Task, WorkSession } from "@lifeos/core";
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import { DurableObject } from "cloudflare:workers";
import * as webpush from "web-push";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  dueNotificationDeliveries,
  EMPTY_NOTIFICATION_COORDINATOR_STATE,
  nextNotificationAlarm,
  notificationCopy,
  reconcileNotificationState,
  type NotificationCoordinatorState,
  type NotificationDelivery,
  type NotificationPreferences,
  type StoredPushSubscription,
} from "../lib/notifications/notification-coordinator";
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

export class LifeOSUser extends DurableObject<CloudflareEnv> implements LifeChangeProposalStore {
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
      return this.handleNotificationCoordination(request);
    }

    const applyProposal = /^\/proposals\/([^/]+)\/apply$/.exec(url.pathname);
    if (request.method === "POST" && applyProposal) {
      return handleApplyLifeChangeProposalRequest(request, decodeURIComponent(applyProposal[1]), this);
    }

    const undoChangeSet = /^\/change-sets\/([^/]+)\/undo$/.exec(url.pathname);
    if (request.method === "POST" && undoChangeSet) {
      return handleUndoChangeSetRequest(request, decodeURIComponent(undoChangeSet[1]), this);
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

  private setWorkspaceRevision(revision: number): void {
    this.ctx.storage.sql.exec(
      `INSERT INTO metadata (key, value) VALUES ('workspace_revision', ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      String(revision),
    );
  }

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
      return true;
    });
    if (committed) this.ctx.waitUntil(this.reconcileNotificationCoordination());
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
      return nextRevision;
    });
    if (revision !== undefined) this.ctx.waitUntil(this.reconcileNotificationCoordination());
    return revision;
  }

  private upsertEntity(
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

  private deleteEntity(entityType: EntityType, entityId: string): void {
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
          preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, ...parsed.preferences },
          subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
          deliveries: Array.isArray(parsed.deliveries) ? parsed.deliveries : [],
          reconciledAt: parsed.reconciledAt,
        };
      } catch {
        return EMPTY_NOTIFICATION_COORDINATOR_STATE;
      }
    }
    return EMPTY_NOTIFICATION_COORDINATOR_STATE;
  }

  private saveNotificationState(state: NotificationCoordinatorState, now: string): void {
    this.ctx.storage.sql.exec(
      `INSERT INTO system_state (namespace, payload, updated_at)
       VALUES ('reminders', ?, ?)
       ON CONFLICT (namespace) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
      JSON.stringify(state),
      now,
    );
  }

  private async scheduleNextNotificationAlarm(state: NotificationCoordinatorState): Promise<void> {
    const env = this.notificationEnv();
    if (
      !state.preferences.enabled ||
      state.subscriptions.length === 0 ||
      !env.VAPID_PUBLIC_KEY ||
      !env.VAPID_PRIVATE_KEY ||
      !env.VAPID_SUBJECT
    ) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const next = nextNotificationAlarm(state);
    if (next === undefined) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.ctx.storage.setAlarm(Math.max(Date.now() + 1_000, next));
  }

  private async reconcileNotificationCoordination(): Promise<NotificationCoordinatorState> {
    const now = new Date().toISOString();
    const state = reconcileNotificationState(this.getSnapshot(), this.getNotificationState(), now);
    this.saveNotificationState(state, now);
    await this.scheduleNextNotificationAlarm(state);
    return state;
  }

  private normalizedPreferences(value: unknown): NotificationPreferences {
    const input = value && typeof value === "object" ? value as Partial<NotificationPreferences> : {};
    const clamp = (candidate: unknown, fallback: number, minimum: number, maximum: number) =>
      typeof candidate === "number" && Number.isFinite(candidate)
        ? Math.min(maximum, Math.max(minimum, Math.round(candidate)))
        : fallback;
    return {
      enabled: input.enabled === true,
      upcomingLeadMinutes: clamp(input.upcomingLeadMinutes, 10, 0, 120),
      driftGraceMinutes: clamp(input.driftGraceMinutes, 15, 5, 180),
    };
  }

  private notificationResponse(state: NotificationCoordinatorState): Response {
    const env = this.notificationEnv();
    const configured = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT);
    return json({
      configured,
      ...(env.VAPID_PUBLIC_KEY ? { publicKey: env.VAPID_PUBLIC_KEY } : {}),
      state,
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
    let state = this.getNotificationState();
    const now = new Date().toISOString();
    if (action === "get") return this.notificationResponse(state);
    if (action === "preferences") {
      state = { ...state, preferences: this.normalizedPreferences(body.preferences) };
    } else if (action === "subscribe") {
      const input = body.subscription as Partial<StoredPushSubscription> | undefined;
      if (!input?.endpoint || !input.keys?.p256dh || !input.keys.auth) {
        return json({ error: "A complete browser push subscription is required." }, 400);
      }
      const existing = state.subscriptions.find((item) => item.endpoint === input.endpoint);
      const subscription: StoredPushSubscription = {
        id: existing?.id ?? crypto.randomUUID(),
        endpoint: input.endpoint,
        expirationTime: input.expirationTime ?? null,
        keys: { p256dh: input.keys.p256dh, auth: input.keys.auth },
        userAgent: input.userAgent,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      state = {
        ...state,
        preferences: this.normalizedPreferences(body.preferences ?? { ...state.preferences, enabled: true }),
        subscriptions: [...state.subscriptions.filter((item) => item.endpoint !== subscription.endpoint), subscription],
      };
    } else if (action === "unsubscribe") {
      const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
      state = { ...state, subscriptions: state.subscriptions.filter((item) => item.endpoint !== endpoint) };
    } else if (action !== "reconcile") {
      return json({ error: "Unknown notification coordination action." }, 400);
    }
    state = reconcileNotificationState(this.getSnapshot(), state, now);
    this.saveNotificationState(state, now);
    await this.scheduleNextNotificationAlarm(state);
    return this.notificationResponse(state);
  }

  async alarm(): Promise<void> {
    const env = this.notificationEnv();
    let state = reconcileNotificationState(this.getSnapshot(), this.getNotificationState(), new Date().toISOString());
    if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT || !state.preferences.enabled) {
      await this.scheduleNextNotificationAlarm(state);
      return;
    }
    webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
    const snapshot = this.getSnapshot();
    const now = new Date().toISOString();
    const due = dueNotificationDeliveries(snapshot, state, now);
    const updated = new Map<string, NotificationDelivery>();
    const expiredEndpoints = new Set<string>();
    for (const item of due) {
      const copy = notificationCopy(item, snapshot);
      let delivered = false;
      let failure = "No active browser subscriptions.";
      for (const subscription of state.subscriptions) {
        try {
          await webpush.sendNotification(
            { endpoint: subscription.endpoint, expirationTime: subscription.expirationTime, keys: subscription.keys },
            JSON.stringify(copy),
            { TTL: 60 * 60 },
          );
          delivered = true;
        } catch (error) {
          const statusCode = typeof error === "object" && error && "statusCode" in error
            ? Number((error as { statusCode?: unknown }).statusCode)
            : undefined;
          if (statusCode === 404 || statusCode === 410) expiredEndpoints.add(subscription.endpoint);
          failure = error instanceof Error ? error.message : "Push delivery failed.";
        }
      }
      updated.set(item.id, delivered
        ? { ...item, status: "sent", sentAt: now, error: undefined }
        : { ...item, status: "failed", failedAt: now, error: failure });
    }
    state = {
      ...state,
      subscriptions: state.subscriptions.filter((item) => !expiredEndpoints.has(item.endpoint)),
      deliveries: state.deliveries.map((item) => updated.get(item.id) ?? item),
    };
    this.saveNotificationState(state, now);
    await this.scheduleNextNotificationAlarm(state);
  }

}
