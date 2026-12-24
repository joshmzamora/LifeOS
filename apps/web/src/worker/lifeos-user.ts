/**
 * Authoritative SQLite Durable Object; maintain revisions, migrations and retired notification alarms.
 * See root AGENTS.md and docs/RUNTIME_DATA_FLOW.md for cross-file invariants.
 */
import type { AppliedChangeSet } from "@lifeos/commands";
import type { EntityType, Event, LifeOSSnapshot, Routine, Task, WorkSession } from "@lifeos/core";
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import { DurableObject } from "cloudflare:workers";
import { handlePlanningRequest } from "../server/planning";
import { isChore } from "../lib/todos/chore-model";
import { droppedRounds } from "../lib/todos/finish-chore";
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

const DROPPED_ROUNDS_MIGRATION = "chore_rounds_restored_v1";
/** An app from before the change may still be saving the round after a chore that was just finished. */
const DROPPED_ROUND_SETTLE_MS = 3_600_000;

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
      try {
        this.restoreDroppedRounds();
      } catch (error) {
        // Best effort: nothing was written, and the next read tries again.
        console.warn("Could not check for chores without a next round.", error);
      }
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

  /** Once per workspace: adds the next round of repeating chores whose round was never saved.
   * The marker keeps the restored IDs. See `droppedRounds` for what is left alone. */
  private restoreDroppedRounds(): void {
    const { sql } = this.ctx.storage;
    if ([...sql.exec("SELECT value FROM metadata WHERE key = ?", DROPPED_ROUNDS_MIGRATION)].length) return;
    const now = Date.now();
    const chores = this.getSnapshot().tasks.filter(isChore);
    if (chores.some((task) => task.completed && now - Date.parse(task.completedAt ?? "") < DROPPED_ROUND_SETTLE_MS)) return;
    const history: AppliedChangeSet["changes"] = [];
    if (chores.some((task) => task.completed)) {
      for (const row of sql.exec<PayloadRow>("SELECT payload FROM change_sets WHERE payload LIKE '%LifeOS list: chores%' ORDER BY rowid")) {
        history.push(...(JSON.parse(row.payload) as AppliedChangeSet).changes.filter((change) => change.entityType === "task"));
      }
    }
    const restored = droppedRounds(chores, history, new Date(now).toISOString());
    this.ctx.storage.transactionSync(() => {
      for (const task of restored) this.upsertEntity("task", task);
      if (restored.length) {
        this.setWorkspaceRevision(this.getWorkspaceRevision() + 1);
        this.persistTaskSnapshot();
      }
      sql.exec("INSERT INTO metadata (key, value) VALUES (?, ?)", DROPPED_ROUNDS_MIGRATION, JSON.stringify(restored.map((task) => task.id)));
    });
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

  async alarm(): Promise<void> {
    // Notifications are retired. Clear any alarm left by older deployments.
    await this.ctx.storage.deleteAlarm();
  }

}
