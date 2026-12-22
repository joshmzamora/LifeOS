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
import { LEGACY_TODO_IMPORT_HEADER, TODO_SOURCE_WORKSPACE_HEADER, JOSH_SHARED_TODO_WORKSPACE } from "../lib/storage/profile-todos-routing";

const SHARED_TODOS_PATH = "/shared-todos";
const SHARED_TODOS_LIVE_PATH = "/shared-todos/live";
const SHARED_TODOS_MIGRATION_PATH = "/shared-todos/migration";
const LEGACY_JOSH_MIGRATION_ID = "josh-v1";
const LEGACY_JOSH_TODO_WORKSPACE = JOSH_SHARED_TODO_WORKSPACE;

/** What happened to the shared list while one device's old tasks were still unrecovered.
 * Lets a late recovery give the same result as one that worked the first time. */
interface PendingRecovery {
  /** The shared list just before the first attempt. */
  tasks: Task[];
  /** Tasks this device imported since, exactly as they were first saved. */
  imports: Task[];
  /** This device's edits to old tasks that are not in the shared list yet. */
  updates: { op: TodoOperation; at: string }[];
}

/** The user-visible fields that decide whether two same-ID copies really differ. */
function taskContent(task: Task): string {
  return JSON.stringify({
    title: task.title, notes: task.notes ?? null, completed: task.completed,
    completedAt: task.completedAt ?? null, due: task.due ?? null,
    estimatedMinutes: task.estimatedMinutes ?? null, priority: task.priority,
    schedulingType: task.schedulingType, createdAt: task.createdAt,
  });
}

export class LifeOSUserWithSharedTodos extends LifeOSUserWithCalendarFeed {
  private readonly todoStorage: DurableObjectStorage;
  private readonly todoState: DurableObjectState;
  private readonly todoEnv: CloudflareEnv;
  constructor(state: DurableObjectState, env: CloudflareEnv) {
    super(state, env);
    this.todoStorage = state.storage;
    this.todoState = state;
    this.todoEnv = env;
    state.storage.sql.exec(`CREATE TABLE IF NOT EXISTS shared_todo_ops (id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS shared_todo_deleted (id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS shared_todo_snapshot (id INTEGER PRIMARY KEY, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS shared_todo_migrations (id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS shared_todo_pending_recovery (source TEXT PRIMARY KEY, payload TEXT NOT NULL);`);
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
    for (const task of tasks) this.todoStorage.sql.exec("DELETE FROM shared_todo_deleted WHERE id = ?", task.id);
    this.todoStorage.sql.exec("INSERT OR REPLACE INTO shared_todo_snapshot (id, payload) VALUES (1, ?)", JSON.stringify({ revision: previous.revision + 1, tasks }));
  }

  private broadcastTodos(snapshot = this.readTodos()): void {
    const message = JSON.stringify(snapshot);
    for (const socket of this.todoState.getWebSockets()) {
      try { socket.send(message); } catch { /* Disconnected readers cannot fail a committed edit. */ }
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

  private readPendingRecovery(source: string): PendingRecovery | null {
    const row = [...this.todoStorage.sql.exec<{ payload: string }>("SELECT payload FROM shared_todo_pending_recovery WHERE source = ?", source)][0];
    return row ? JSON.parse(row.payload) as PendingRecovery : null;
  }

  private writePendingRecovery(source: string, pending: PendingRecovery): void {
    this.todoStorage.sql.exec("INSERT OR REPLACE INTO shared_todo_pending_recovery (source, payload) VALUES (?, ?)", source, JSON.stringify(pending));
  }

  /** One-time recovery of a device's old private list into its profile's shared list.
   * Source data stays intact. A failure throws before the marker is written, so the next
   * request retries; PendingRecovery keeps edits made in between from being lost or undone.
   */
  private async restoreDeviceTodos(sourceWorkspaceId: string): Promise<void> {
    const marker = `original-josh-list-v1:${sourceWorkspaceId}`;
    if (this.hasTodoMigration(marker)) return;
    if (!this.readPendingRecovery(sourceWorkspaceId)) {
      this.writePendingRecovery(sourceWorkspaceId, { tasks: this.readTodos().tasks, imports: [], updates: [] });
    }
    const origin = this.todoEnv.LIFEOS_USERS.get(this.todoEnv.LIFEOS_USERS.idFromName(sourceWorkspaceId));
    const response = await origin.fetch("https://lifeos.internal/shared-todos/migration");
    if (!response.ok) throw new Error("Could not read the original device tasks.");
    const data = await response.json() as { snapshot?: TodoSnapshot };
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
      const pending = this.readPendingRecovery(sourceWorkspaceId);
      for (const { task: original, recoveredId } of additions) {
        // The original shared list's delete tombstones always win.
        if ([...this.todoStorage.sql.exec("SELECT id FROM shared_todo_deleted WHERE id = ?", original.id)].length) continue;
        const updates = pending?.updates.filter(({ op }) => op.taskId === original.id) ?? [];
        const task = updates.reduce((tasks, { op, at }) => projectTodo(tasks, op, at), [original])[0];
        const current = super.getSnapshot().tasks.find(existing => existing.id === task.id);
        if (current && taskContent(current) === taskContent(task)) continue;
        const stoodIn = pending?.imports.find(item => item.id === task.id);
        const before = pending?.tasks.find(item => item.id === task.id) ?? stoodIn;
        // The shared list already had this exact copy; only newer shared edits make it differ.
        if (current && before && !updates.length && taskContent(before) === taskContent(original)) continue;
        // A browser import stood in for this task and nobody has touched it since.
        const untouched = current && stoodIn && JSON.stringify(current) === JSON.stringify(stoodIn);
        if (untouched) this.deleteEntity("task", task.id);
        const candidate = current && !untouched ? { ...task, id: recoveredId } : task;
        if ([...this.todoStorage.sql.exec("SELECT id FROM shared_todo_deleted WHERE id = ?", candidate.id)].length) continue;
        if (super.getSnapshot().tasks.some(existing => existing.id === candidate.id)) continue;
        this.upsertEntity("task", candidate);
        imported++;
      }
      if (imported) {
        this.persistTaskSnapshot();
        this.setWorkspaceRevision(this.getWorkspaceRevision() + 1);
      }
      this.todoStorage.sql.exec("INSERT OR IGNORE INTO shared_todo_migrations (id) VALUES (?)", marker);
      this.todoStorage.sql.exec("DELETE FROM shared_todo_pending_recovery WHERE source = ?", sourceWorkspaceId);
    });
    if (imported) this.broadcastTodos();
  }

  async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname === "/todo-document") return serveTodoDocument(request, this.todoStorage);
    this.migrateTaskStorage();
    const path = new URL(request.url).pathname;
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
    if (path === SHARED_TODOS_LIVE_PATH) {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response(null, { status: 426 });
      const pair = new WebSocketPair();
      this.todoState.acceptWebSocket(pair[1]);
      pair[1].send(JSON.stringify(this.readTodos()));
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (path !== SHARED_TODOS_PATH) {
      const response = await super.fetch(request);
      if (response.ok && request.method === "POST" && /\/(apply|undo)$/.test(path)) this.broadcastTodos();
      return response;
    }
    const headers = { "cache-control": "no-store" };
    if (request.method === "GET") {
      return Response.json(this.readTodos(), { headers });
    }
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const text = await request.text();
    if (text.length > 30000) return Response.json({ error: "Task is too large." }, { status: 413 });
    let operation;
    try { operation = parseTodoOperation(JSON.parse(text)); } catch { /* Invalid JSON. */ }
    if (!operation) return Response.json({ error: "Invalid task change." }, { status: 400 });
    const op = operation;
    const result = this.todoStorage.transactionSync(() => {
      const txn = this.todoStorage;
      const snapshot = this.readTodos();
      const workspace = super.getSnapshot();
      if ([...txn.sql.exec("SELECT id FROM shared_todo_ops WHERE id = ?", op.id)].length) return snapshot;
      const deleted = [...txn.sql.exec("SELECT id FROM shared_todo_deleted WHERE id = ?", op.taskId)].length > 0;
      const pending = restoreFrom ? this.readPendingRecovery(restoreFrom) : null;
      const known = snapshot.tasks.some(task => task.id === op.taskId);
      if (restoreFrom && pending && op.kind === "update" && !known && !deleted) {
        // The task is still in the device's unrecovered list. Hold the edit for the
        // recovery; applying it now would do nothing and the device would forget it.
        pending.updates.push({ op, at: new Date().toISOString() });
        this.writePendingRecovery(restoreFrom, pending);
        txn.sql.exec("INSERT INTO shared_todo_ops (id) VALUES (?)", op.id);
        return snapshot;
      }
      let tasks = snapshot.tasks;
      if (op.kind === "restore") {
        if (deleted) txn.sql.exec("DELETE FROM shared_todo_deleted WHERE id = ?", op.taskId);
        tasks = projectTodo(snapshot.tasks, op, new Date().toISOString());
      } else if (!deleted) {
        tasks = projectTodo(snapshot.tasks, op, new Date().toISOString());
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
          for (const session of workspace.workSessions.filter(session => session.taskId === op.taskId && session.status === "planned")) {
            this.upsertEntity("workSession", cancelWorkSessionEntity(session, now, after ? "Task completed." : "Task deleted."));
          }
        }
        this.setWorkspaceRevision(this.getWorkspaceRevision() + 1);
      }
      if (restoreFrom && pending && op.kind === "import" && !known && after) {
        pending.imports.push(after);
        this.writePendingRecovery(restoreFrom, pending);
      }
      this.persistTaskSnapshot();
      return this.readTodos();
    });
    this.broadcastTodos(result);
    return Response.json(result, { headers });
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (message === "ping") socket.send("pong");
    else socket.close(1003, "Read-only task updates");
  }

  webSocketClose(socket: WebSocket) { socket.close(1000, "Connection closed"); }
  webSocketError(socket: WebSocket) { socket.close(1011, "Reconnect to task updates"); }
}
