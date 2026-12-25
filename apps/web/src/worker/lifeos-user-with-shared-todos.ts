/**
 * Authoritative shared tasks, tombstones, legacy recovery and WebSocket updates; preserve idempotency.
 * See root AGENTS.md and docs/RUNTIME_DATA_FLOW.md for cross-file invariants.
 */
import { serveTodoDocument } from "./todo-document";
import { LifeOSUserWithCalendarFeed } from "./lifeos-user-with-calendar-feed";
import type { Task } from "@lifeos/core";
import { TODO_LEGACY_ID_PREFIX } from "../lib/todos/simple-todo-model";
import { parseTodoOperation, projectTodo, type TodoOperation, type TodoSnapshot } from "../lib/storage/shared-todos";
import { prepareEntitySave } from "../server/entity-mutation-invalidation";
import { cancelWorkSessionEntity } from "../lib/work-sessions/work-session-operations";
import { LEGACY_TODO_IMPORT_HEADER, SHARED_TODO_WORKSPACE_IDS, TODO_SOURCE_WORKSPACE_HEADER, JOSH_SHARED_TODO_WORKSPACE, profileOfSharedTodos } from "../lib/storage/profile-todos-routing";
import { ProfileLock } from "./profile-lock";
import { ownerResetsFor } from "./profile-lock-http";

const SHARED_TODOS_PATH = "/shared-todos";
const SHARED_TODOS_LIVE_PATH = "/shared-todos/live";
const SHARED_TODOS_MIGRATION_PATH = "/shared-todos/migration";
/** When this workspace's own history began. Only another object asks (docs/PROFILE_LOCK.md). */
const WORKSPACE_SINCE_PATH = "/workspace-since";
const DEVICE_MARKER = "original-josh-list-v1:";
const LEGACY_JOSH_MIGRATION_ID = "josh-v1";
const LEGACY_JOSH_TODO_WORKSPACE = JOSH_SHARED_TODO_WORKSPACE;

/** Above the longest valid change: 20,000 characters of notes can each take six in JSON. A device
 * sends its changes in order, so refusing one it accepted would block every later one. */
const MAX_TODO_OPERATION_LENGTH = 200_000;

/** A recovery that takes longer than this counts as failed, so it can't hold up the list. */
const DEVICE_RECOVERY_TIMEOUT_MS = 3000;

/** Rows in shared_todo_pending_recovery: what happened to the shared list while one device's
 * old tasks were still unrecovered, so a late recovery ends like one that worked at once.
 * - started: recovery of this source has begun and not finished.
 * - version: a copy of the task the shared list has already had.
 * - standIn: the task as this device re-added it, before its old copy was recovered.
 * - settled: the task was deleted and then restored; the shared copy is final.
 * - update: this device's edit to an old task that is not in the shared list yet. */
type PendingKind = "started" | "version" | "standIn" | "settled" | "update";
interface HeldUpdate { op: TodoOperation; at: string }

/** What the user wrote, without timestamps: a browser re-import gets new ones. */
function taskContent(task: Task): string {
  return JSON.stringify({
    title: task.title, notes: task.notes ?? null, completed: task.completed,
    due: task.due ?? null, estimatedMinutes: task.estimatedMinutes ?? null,
    priority: task.priority, schedulingType: task.schedulingType,
  });
}

function sameTask(left: Task, right: Task): boolean {
  return taskContent(left) === taskContent(right) && left.createdAt === right.createdAt
    && (left.completedAt ?? null) === (right.completedAt ?? null);
}

async function withTimeout<T>(work: Promise<T>, milliseconds: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Timed out reading the original device tasks.")), milliseconds);
  });
  try { return await Promise.race([work, timeout]); } finally { clearTimeout(timer); }
}

export class LifeOSUserWithSharedTodos extends LifeOSUserWithCalendarFeed {
  private readonly todoStorage: DurableObjectStorage;
  private readonly todoState: DurableObjectState;
  private readonly todoEnv: CloudflareEnv;
  private readonly lock: ProfileLock;
  constructor(state: DurableObjectState, env: CloudflareEnv) {
    super(state, env);
    this.todoStorage = state.storage;
    this.todoState = state;
    this.todoEnv = env;
    state.storage.sql.exec(`CREATE TABLE IF NOT EXISTS shared_todo_ops (id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS shared_todo_deleted (id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS shared_todo_snapshot (id INTEGER PRIMARY KEY, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS shared_todo_migrations (id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS shared_todo_pending_recovery (source TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS shared_todo_pending_recovery_key ON shared_todo_pending_recovery (kind, source, id);`);
    this.lock = new ProfileLock({
      storage: state.storage,
      sockets: () => state.getWebSockets(),
      ownerResets: () => ownerResetsFor(env, this.profile()),
      hasOpened: (workspaceId) => this.hasTodoMigration(DEVICE_MARKER + workspaceId),
      workspaceSince: (workspaceId) => this.readWorkspaceSince(workspaceId),
      periods: () => {
        const { POD_LOCK_WAIT_MS: wait, POD_LOCK_HISTORY_MS: history } = env as { POD_LOCK_WAIT_MS?: string; POD_LOCK_HISTORY_MS?: string };
        return { ...(wait ? { waitMs: Number(wait) } : {}), ...(history ? { historyMs: Number(history) } : {}) };
      },
    });
  }

  /** Whose shared list this object holds. An object knows its ID, not the name that ID was made from. */
  private profile(): string | null {
    const id = this.todoState.id?.toString();
    const workspaceId = id && SHARED_TODO_WORKSPACE_IDS.find((name) => this.todoEnv.LIFEOS_USERS.idFromName(name).toString() === id);
    return workspaceId ? profileOfSharedTodos(workspaceId) : null;
  }

  /** Server times only: what a device says about its own past is not evidence. */
  private workspaceSince(): number | null {
    const first = this.lock.workspaceSince();
    // From before that was kept, a workspace has its first change and the last time each setting was saved.
    const rows = [...this.todoStorage.sql.exec<{ at: string | null }>(`SELECT MIN(at) AS at FROM (SELECT applied_at AS at FROM change_sets
      UNION ALL SELECT updated_at FROM personal_state UNION ALL SELECT updated_at FROM personal_state_v2 UNION ALL SELECT updated_at FROM simple_todo_state)`)];
    const times = [first, Date.parse(rows[0]?.at ?? "")].filter((time): time is number => time !== null && Number.isFinite(time));
    return times.length ? Math.min(...times) : null;
  }

  private async readWorkspaceSince(workspaceId: string): Promise<number | null> {
    const response = await this.todoEnv.LIFEOS_USERS.get(this.todoEnv.LIFEOS_USERS.idFromName(workspaceId)).fetch(`https://lifeos.internal${WORKSPACE_SINCE_PATH}`);
    if (!response.ok) return null;
    const { since } = await response.json() as { since?: unknown };
    return typeof since === "number" ? since : null;
  }
  private migrateTaskStorage(): void {
    if (this.hasTodoMigration("workspace-tasks-v1")) return;
    this.todoStorage.transactionSync(() => {
      const old = this.readStoredTodos();
      const existing = new Map(super.getSnapshot().tasks.map(task => [task.id, task]));
      for (const task of old.tasks) {
        const current = existing.get(task.id);
        if (!current || task.updatedAt >= current.updatedAt) this.upsertEntity("task", task);
      }
      for (const task of this.mergeLegacyTaskCopies(super.getSnapshot().tasks)) this.upsertEntity("task", task);
      for (const row of this.todoStorage.sql.exec<{ id: string }>("SELECT id FROM shared_todo_deleted")) this.deleteEntity("task", row.id);
      this.persistTaskSnapshot();
      this.setWorkspaceRevision(this.getWorkspaceRevision() + 1);
      this.todoStorage.sql.exec("INSERT INTO shared_todo_migrations (id) VALUES (?)", "workspace-tasks-v1");
    });
  }

  /** Old browser imports used a legacy ID while Calendar retained its original ID.
   * Merge only explicitly linked copies, preserving the latest edit and work history. */
  private mergeLegacyTaskCopies(tasks: Task[]): Task[] {
    const byId = new Map(tasks.map(task => [task.id, task]));
    const sessions = super.getSnapshot().workSessions;
    for (const task of tasks) {
      const legacy = task.notes?.split("\n").find(line => line.startsWith(TODO_LEGACY_ID_PREFIX))?.slice(TODO_LEGACY_ID_PREFIX.length);
      if (!legacy) continue;
      const targetId = `legacy:${legacy}`;
      if (task.id === targetId) continue;
      const target = byId.get(targetId);
      const deleted = [...this.todoStorage.sql.exec("SELECT id FROM shared_todo_deleted WHERE id = ?", targetId)].length > 0;
      if (!target && !deleted) continue;
      if (target && !deleted) {
        byId.set(targetId, task.updatedAt > target.updatedAt ? { ...task, id: targetId, createdAt: target.createdAt } : target);
        for (const session of sessions.filter(item => item.taskId === task.id)) this.upsertEntity("workSession", { ...session, taskId: targetId });
      }
      byId.delete(task.id);
      this.deleteEntity("task", task.id);
      this.todoStorage.sql.exec("INSERT OR IGNORE INTO shared_todo_deleted (id) VALUES (?)", task.id);
    }
    return [...byId.values()];
  }

  protected persistTaskSnapshot(): void {
    const previous = this.readStoredTodos();
    const tasks = super.getSnapshot().tasks;
    const ids = new Set(tasks.map(task => task.id));
    for (const task of previous.tasks) {
      if (!ids.has(task.id)) this.todoStorage.sql.exec("INSERT OR IGNORE INTO shared_todo_deleted (id) VALUES (?)", task.id);
    }
    const deleted = new Set([...this.todoStorage.sql.exec<{ id: string }>("SELECT id FROM shared_todo_deleted")].map(row => row.id));
    for (const task of tasks) if (deleted.has(task.id)) this.clearTombstone(task.id);
    this.todoStorage.sql.exec("INSERT OR REPLACE INTO shared_todo_snapshot (id, payload) VALUES (1, ?)", JSON.stringify({ revision: previous.revision + 1, tasks }));
  }

  private broadcastTodos(snapshot = this.readTodos()): void {
    const message = JSON.stringify(snapshot);
    for (const socket of this.todoState.getWebSockets()) {
      try {
        if (this.lock.socketAllowed(socket)) socket.send(message);
        else socket.close(4401, "Unlock to sync");
      } catch { /* Disconnected readers cannot fail a committed edit. */ }
    }
  }

  private readTodos(): TodoSnapshot {
    return { revision: this.readStoredTodos().revision, tasks: super.getSnapshot().tasks };
  }

  private readStoredTodos(): TodoSnapshot {
    const row = [...this.todoStorage.sql.exec<{ payload: string }>("SELECT payload FROM shared_todo_snapshot WHERE id = 1")][0];
    return row ? JSON.parse(row.payload) as TodoSnapshot : { revision: 0, tasks: [] };
  }
  private hasTodoMigration(id: string): boolean {
    return [...this.todoStorage.sql.exec("SELECT id FROM shared_todo_migrations WHERE id = ?", id)].length > 0;
  }

  private async importLegacyJosh(): Promise<void> {
    if (this.hasTodoMigration(LEGACY_JOSH_MIGRATION_ID)) return;
    const legacy = this.todoEnv.LIFEOS_USERS.get(this.todoEnv.LIFEOS_USERS.idFromName(LEGACY_JOSH_TODO_WORKSPACE));
    const response = await legacy.fetch("https://lifeos.internal/shared-todos/migration");
    if (!response.ok) throw new Error("Existing tasks could not be recovered. Retry sync.");
    const data = await response.json() as { snapshot: TodoSnapshot; deleted: { id: string }[]; operations: { id: string }[] };
    if (!Array.isArray(data.snapshot?.tasks) || !Array.isArray(data.deleted) || !Array.isArray(data.operations)) throw new Error("Invalid legacy task recovery.");
    this.todoStorage.transactionSync(() => {
      if (this.hasTodoMigration(LEGACY_JOSH_MIGRATION_ID)) return;
      const sql = this.todoStorage.sql;
      for (const row of data.deleted) sql.exec("INSERT OR IGNORE INTO shared_todo_deleted (id) VALUES (?)", row.id);
      for (const row of data.operations) sql.exec("INSERT OR IGNORE INTO shared_todo_ops (id) VALUES (?)", row.id);
      const current = this.readTodos();
      let tasks = current.tasks;
      for (const task of data.snapshot.tasks) {
        if ([...sql.exec("SELECT id FROM shared_todo_deleted WHERE id = ?", task.id)].length) continue;
        const op = parseTodoOperation({ id: task.id, taskId: task.id, kind: "import", patch: task });
        if (op && !tasks.some(current => current.id === task.id)) {
          tasks = projectTodo(tasks, op, task.updatedAt).map(current => current.id === task.id ? { ...current, createdAt: task.createdAt, updatedAt: task.updatedAt, completedAt: task.completedAt } : current);
        }
      }
      tasks = tasks.filter(task => ![...sql.exec("SELECT id FROM shared_todo_deleted WHERE id = ?", task.id)].length);
      for (const task of this.mergeLegacyTaskCopies(tasks)) this.upsertEntity("task", task);
      for (const row of sql.exec<{ id: string }>("SELECT id FROM shared_todo_deleted")) this.deleteEntity("task", row.id);
      this.persistTaskSnapshot();
      this.setWorkspaceRevision(this.getWorkspaceRevision() + 1);
      sql.exec("INSERT INTO shared_todo_migrations (id) VALUES (?)", LEGACY_JOSH_MIGRATION_ID);
    });
  }

  private pendingRows<T>(source: string, kind: PendingKind, id: string): T[] {
    return [...this.todoStorage.sql.exec<{ payload: string }>("SELECT payload FROM shared_todo_pending_recovery WHERE kind = ? AND source = ? AND id = ? ORDER BY rowid", kind, source, id)]
      .map(row => JSON.parse(row.payload) as T);
  }

  private addPending(source: string, kind: PendingKind, id: string, payload: unknown = null): void {
    this.todoStorage.sql.exec("INSERT INTO shared_todo_pending_recovery (source, kind, id, payload) VALUES (?, ?, ?, ?)", source, kind, id, JSON.stringify(payload));
  }

  private removePending(source: string, kind: PendingKind, id: string): void {
    this.todoStorage.sql.exec("DELETE FROM shared_todo_pending_recovery WHERE kind = ? AND source = ? AND id = ?", kind, source, id);
  }

  private pendingSources(): string[] {
    return [...this.todoStorage.sql.exec<{ source: string }>("SELECT source FROM shared_todo_pending_recovery WHERE kind = 'started'")].map(row => row.source);
  }

  /** The shared list now has `task` from `source`. For every other waiting device it is a
   * known version, and no longer just that device's own stand-in. */
  private noteSharedVersion(task: Task, source: string | null): void {
    for (const other of this.pendingSources()) {
      if (other === source) continue;
      this.removePending(other, "standIn", task.id);
      this.addPending(other, "version", task.id, task);
    }
  }

  /** A restored task is final: its tombstone would have blocked any later recovery too. */
  private clearTombstone(id: string): void {
    this.todoStorage.sql.exec("DELETE FROM shared_todo_deleted WHERE id = ?", id);
    for (const source of this.pendingSources()) this.addPending(source, "settled", id);
  }

  private cancelPlannedSessions(taskId: string, now: string, reason: string): void {
    for (const session of super.getSnapshot().workSessions.filter(item => item.taskId === taskId && item.status === "planned")) {
      this.upsertEntity("workSession", cancelWorkSessionEntity(session, now, reason));
    }
  }

  private async readDeviceTodos(sourceWorkspaceId: string): Promise<{ snapshot?: TodoSnapshot }> {
    const origin = this.todoEnv.LIFEOS_USERS.get(this.todoEnv.LIFEOS_USERS.idFromName(sourceWorkspaceId));
    const response = await origin.fetch("https://lifeos.internal/shared-todos/migration");
    if (!response.ok) throw new Error("Could not read the original device tasks.");
    return response.json();
  }

  /** One-time recovery of a device's old private list into its profile's shared list.
   * Source data stays intact. A failure throws before the marker is written, so the next
   * request retries; the pending rows keep edits made in between from being lost or undone.
   */
  private async restoreDeviceTodos(sourceWorkspaceId: string): Promise<void> {
    const marker = DEVICE_MARKER + sourceWorkspaceId;
    if (this.hasTodoMigration(marker)) return;
    if (!this.pendingRows(sourceWorkspaceId, "started", "").length) {
      this.todoStorage.transactionSync(() => {
        this.addPending(sourceWorkspaceId, "started", "");
        for (const task of this.readTodos().tasks) this.addPending(sourceWorkspaceId, "version", task.id, task);
      });
    }
    const data = await withTimeout(this.readDeviceTodos(sourceWorkspaceId), DEVICE_RECOVERY_TIMEOUT_MS);
    if (!data.snapshot || !Number.isSafeInteger(data.snapshot.revision) || !Array.isArray(data.snapshot.tasks)) {
      throw new Error("Invalid task backup from device workspace.");
    }
    const additions: { task: Task; recoveredId: string }[] = [];
    for (const task of data.snapshot.tasks) {
      const parsed = parseTodoOperation({ id: "restore-check", taskId: task.id, kind: "import", patch: task });
      if (!parsed || parsed.patch.title !== task.title || parsed.patch.notes !== task.notes
        || parsed.patch.completed !== task.completed || parsed.patch.priority !== task.priority
        || parsed.patch.schedulingType !== task.schedulingType || parsed.patch.due !== task.due
        || parsed.patch.createdAt !== task.createdAt || parsed.patch.completedAt !== task.completedAt
        || parsed.patch.estimatedMinutes !== task.estimatedMinutes) {
        throw new Error("A prior device task could not be restored without losing its fields.");
      }
      // Precompute recovered IDs outside the transaction so concurrent migrations cannot
      // collide or discard differing edits that arrived during the source fetch.
      const input = new TextEncoder().encode(`${sourceWorkspaceId}:${task.id}`);
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", input)))
        .map(byte => byte.toString(16).padStart(2, "0")).join("");
      additions.push({ task, recoveredId: `recovered:${hash}` });
    }
    let imported = 0;
    this.todoStorage.transactionSync(() => {
      if (this.hasTodoMigration(marker)) return;
      for (const { task: original, recoveredId } of additions) {
        // The original shared list's delete tombstones always win.
        if ([...this.todoStorage.sql.exec("SELECT id FROM shared_todo_deleted WHERE id = ?", original.id)].length) continue;
        if (this.pendingRows(sourceWorkspaceId, "settled", original.id).length) continue;
        const updates = this.pendingRows<HeldUpdate>(sourceWorkspaceId, "update", original.id);
        const task = updates.reduce((tasks, { op, at }) => projectTodo(tasks, op, at), [original])[0];
        const current = super.getSnapshot().tasks.find(existing => existing.id === task.id);
        const [standIn] = this.pendingRows<Task>(sourceWorkspaceId, "standIn", task.id);
        // Nobody has touched the copy this device re-added, so its real old task takes over.
        const untouched = current && standIn && JSON.stringify(current) === JSON.stringify(standIn);
        // The shared list has already had this exact copy; only newer shared edits make it differ.
        const superseded = !untouched && !updates.length
          && this.pendingRows<Task>(sourceWorkspaceId, "version", task.id).some(version => taskContent(version) === taskContent(original));
        if (current && (sameTask(current, task) || superseded)) {
          this.noteSharedVersion(original, sourceWorkspaceId);
          continue;
        }
        if (untouched) {
          this.deleteEntity("task", task.id);
          if (task.completed) this.cancelPlannedSessions(task.id, new Date().toISOString(), "Task completed.");
        }
        const candidate = current && !untouched ? { ...task, id: recoveredId } : task;
        if ([...this.todoStorage.sql.exec("SELECT id FROM shared_todo_deleted WHERE id = ?", candidate.id)].length) continue;
        if (super.getSnapshot().tasks.some(existing => existing.id === candidate.id)) continue;
        this.upsertEntity("task", candidate);
        if (candidate.id === original.id) this.noteSharedVersion(original, sourceWorkspaceId);
        imported++;
      }
      if (imported) {
        this.persistTaskSnapshot();
        this.setWorkspaceRevision(this.getWorkspaceRevision() + 1);
      }
      this.todoStorage.sql.exec("INSERT OR IGNORE INTO shared_todo_migrations (id) VALUES (?)", marker);
      this.lock.noteDevice(sourceWorkspaceId);
      this.todoStorage.sql.exec("DELETE FROM shared_todo_pending_recovery WHERE source = ?", sourceWorkspaceId);
    });
    if (imported) this.broadcastTodos();
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/profile-lock" || path.startsWith("/profile-lock/")) return this.lock.serve(request);
    // Before anything else, for every path: nothing below is reachable without passing the lock.
    const refusal = this.lock.refusal(request);
    if (refusal) return refusal;
    this.lock.noteWorkspace();
    if (path === "/todo-document") return serveTodoDocument(request, this.todoStorage);
    if (path === WORKSPACE_SINCE_PATH) return Response.json({ since: this.workspaceSince() });
    this.migrateTaskStorage();
    const restoreFrom = request.headers.get(TODO_SOURCE_WORKSPACE_HEADER);
    if (restoreFrom && (path === SHARED_TODOS_PATH || path === SHARED_TODOS_LIVE_PATH)) {
      try {
        await this.restoreDeviceTodos(restoreFrom);
      } catch (error) {
        // Best-effort, like the legacy import below: the device's own list and its
        // missing marker are untouched, so the next request retries.
        console.warn("Old device To Do list not recovered yet; retrying on the next request.", error);
      }
    }
    if (path === SHARED_TODOS_MIGRATION_PATH && request.method === "GET") {
      return Response.json({ snapshot: this.readTodos(), deleted: [...this.todoStorage.sql.exec("SELECT id FROM shared_todo_deleted")], operations: [...this.todoStorage.sql.exec("SELECT id FROM shared_todo_ops")] });
    }
    if ((path === SHARED_TODOS_PATH || path === SHARED_TODOS_LIVE_PATH)
      && request.headers.get(LEGACY_TODO_IMPORT_HEADER) === "1") {
      try {
        await this.importLegacyJosh();
      } catch {
        // Legacy recovery is best-effort. A temporary migration failure must never
        // block the active profile from reading or changing its current To Do list.
        // Because the migration marker is written only after a successful import,
        // the next request will retry recovery automatically.
      }
    }
    // Recovery waits on another object, and the lock may have started meanwhile.
    const nowRefused = this.lock.refusal(request);
    if (nowRefused) return nowRefused;
    if (path === SHARED_TODOS_LIVE_PATH) {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response(null, { status: 426 });
      const pair = new WebSocketPair();
      this.todoState.acceptWebSocket(pair[1]);
      this.lock.bindSocket(pair[1], request);
      pair[1].send(JSON.stringify(this.readTodos()));
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (path !== SHARED_TODOS_PATH) {
      const response = await super.fetch(request);
      if (response.ok && request.method === "POST" && /\/(apply|undo)$/.test(path)) this.broadcastTodos();
      return response;
    }
    const headers = { "cache-control": "no-store", ...this.lock.answerHeaders(request) };
    if (request.method === "GET") {
      return Response.json(this.readTodos(), { headers });
    }
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const text = await request.text();
    if (text.length > MAX_TODO_OPERATION_LENGTH) return Response.json({ error: "Task is too large." }, { status: 413 });
    let operation;
    try { operation = parseTodoOperation(JSON.parse(text)); } catch { /* Invalid JSON. */ }
    if (!operation) return Response.json({ error: "Invalid task change." }, { status: 400 });
    // So may reading the change.
    const lateRefusal = this.lock.refusal(request);
    if (lateRefusal) return lateRefusal;
    const op = operation;
    const result = this.todoStorage.transactionSync(() => {
      const txn = this.todoStorage;
      const snapshot = this.readTodos();
      const workspace = super.getSnapshot();
      if ([...txn.sql.exec("SELECT id FROM shared_todo_ops WHERE id = ?", op.id)].length) return snapshot;
      const deleted = [...txn.sql.exec("SELECT id FROM shared_todo_deleted WHERE id = ?", op.taskId)].length > 0;
      const waiting = restoreFrom && this.pendingRows(restoreFrom, "started", "").length ? restoreFrom : null;
      const known = snapshot.tasks.some(task => task.id === op.taskId);
      if (waiting && op.kind === "update" && !known && !deleted) {
        // The task is still in the device's unrecovered list. Hold the edit for the
        // recovery; applying it now would do nothing and the device would forget it.
        this.addPending(waiting, "update", op.taskId, { op, at: new Date().toISOString() } satisfies HeldUpdate);
        txn.sql.exec("INSERT INTO shared_todo_ops (id) VALUES (?)", op.id);
        return snapshot;
      }
      let tasks = snapshot.tasks;
      if (op.kind === "restore") {
        if (deleted) this.clearTombstone(op.taskId);
        tasks = projectTodo(snapshot.tasks, op, new Date().toISOString());
      } else if (!deleted) {
        tasks = projectTodo(snapshot.tasks, op, new Date().toISOString());
      }
      const added = !known && (op.kind === "import" || op.kind === "create") && tasks.find(task => task.id === op.taskId);
      if (added) {
        if (op.kind === "import") this.noteSharedVersion(added, waiting);
        if (waiting) {
          this.addPending(waiting, "version", added.id, added);
          this.addPending(waiting, "standIn", added.id, added);
          for (const held of this.pendingRows<HeldUpdate>(waiting, "update", added.id)) tasks = projectTodo(tasks, held.op, held.at);
          this.removePending(waiting, "update", added.id);
        }
      }
      if (op.kind === "delete") txn.sql.exec("INSERT OR IGNORE INTO shared_todo_deleted (id) VALUES (?)", op.taskId);
      txn.sql.exec("INSERT INTO shared_todo_ops (id) VALUES (?)", op.id);
      const before = workspace.tasks.find(task => task.id === op.taskId);
      const after = tasks.find(task => task.id === op.taskId);
      const now = new Date().toISOString();
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        if (after) {
          this.upsertEntity("task", after);
          for (const change of prepareEntitySave(workspace, "task", after, now).invalidated) this.upsertEntity(change.entityType, change.entity);
        } else this.deleteEntity("task", op.taskId);
        if (!after || after.completed) {
          this.cancelPlannedSessions(op.taskId, now, after ? "Task completed." : "Task deleted.");
        }
        this.setWorkspaceRevision(this.getWorkspaceRevision() + 1);
      }
      this.persistTaskSnapshot();
      return this.readTodos();
    });
    this.broadcastTodos(result);
    return Response.json(result, { headers });
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (!this.lock.socketAllowed(socket)) socket.close(4401, "Unlock to sync");
    else if (message === "ping") socket.send("pong");
    else socket.close(1003, "Read-only task updates");
  }

  webSocketClose(socket: WebSocket) { socket.close(1000, "Connection closed"); }
  webSocketError(socket: WebSocket) { socket.close(1011, "Reconnect to task updates"); }
}
