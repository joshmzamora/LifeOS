import type { AppliedChangeSet } from "@lifeos/commands";
import type { EntityType, Event, LifeOSSnapshot, Routine, Task } from "@lifeos/core";
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import { DurableObject } from "cloudflare:workers";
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

      INSERT OR IGNORE INTO metadata (key, value) VALUES ('schema_version', '1');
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
    return this.ctx.storage.transactionSync(() => {
      if (this.getWorkspaceRevision() !== changeSet.revisionBefore) return false;
      for (const change of changeSet.changes) {
        const rows = this.ctx.storage.sql.exec<PayloadRow>(
          "SELECT payload FROM entities WHERE entity_type = ? AND id = ? LIMIT 1",
          change.entityType,
          change.entityId,
        );
        let currentPayload: string | undefined;
        for (const row of rows) currentPayload = row.payload;
        const expected = change.before === null ? undefined : JSON.stringify(change.before);
        if (currentPayload !== expected) return false;
      }

      for (const change of changeSet.changes) {
        if (change.after) this.upsertEntity(change.entityType, change.after);
        else {
          this.ctx.storage.sql.exec(
            "DELETE FROM entities WHERE entity_type = ? AND id = ?",
            change.entityType,
            change.entityId,
          );
        }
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
    return this.ctx.storage.transactionSync(() => {
      for (const change of changeSet.changes) {
        const rows = this.ctx.storage.sql.exec<PayloadRow>(
          "SELECT payload FROM entities WHERE entity_type = ? AND id = ? LIMIT 1",
          change.entityType,
          change.entityId,
        );
        let currentPayload: string | undefined;
        for (const row of rows) currentPayload = row.payload;
        const expected = change.after === null ? undefined : JSON.stringify(change.after);
        if (currentPayload !== expected) return undefined;
      }

      const currentRevision = this.getWorkspaceRevision();
      const nextRevision = currentRevision + 1;
      const undoneChangeSet: AppliedChangeSet = { ...changeSet, undoneAt };
      const proposalRecord = this.getLifeChangeProposal(changeSet.proposalId);

      for (const change of [...changeSet.changes].reverse()) {
        if (change.before) this.upsertEntity(change.entityType, change.before);
        else {
          this.ctx.storage.sql.exec(
            "DELETE FROM entities WHERE entity_type = ? AND id = ?",
            change.entityType,
            change.entityId,
          );
        }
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
  }

  private upsertEntity(
    entityType: EntityType,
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

}
