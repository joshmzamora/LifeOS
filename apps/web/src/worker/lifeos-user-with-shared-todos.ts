import { LifeOSUserWithCalendarFeed } from "./lifeos-user-with-calendar-feed";
import { parseTodoOperation, projectTodo, type TodoSnapshot } from "../lib/storage/shared-todos";
import { LEGACY_TODO_IMPORT_HEADER } from "../lib/storage/profile-todos-routing";

const SHARED_TODOS_PATH = "/shared-todos";
const SHARED_TODOS_LIVE_PATH = "/shared-todos/live";
const SHARED_TODOS_MIGRATION_PATH = "/shared-todos/migration";
const LEGACY_JOSH_MIGRATION_ID = "josh-v1";
const LEGACY_JOSH_TODO_WORKSPACE = "lifeos-shared-josh-todos-v1";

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
      CREATE TABLE IF NOT EXISTS shared_todo_migrations (id TEXT PRIMARY KEY);`);
  }
  private readTodos(): TodoSnapshot {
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
      sql.exec("INSERT OR REPLACE INTO shared_todo_snapshot (id, payload) VALUES (1, ?)", JSON.stringify({ revision: current.revision + 1, tasks }));
      sql.exec("INSERT INTO shared_todo_migrations (id) VALUES (?)", LEGACY_JOSH_MIGRATION_ID);
    });
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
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
    if (path !== SHARED_TODOS_PATH) return super.fetch(request);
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
      if ([...txn.sql.exec("SELECT id FROM shared_todo_ops WHERE id = ?", op.id)].length) return snapshot;
      const deleted = [...txn.sql.exec("SELECT id FROM shared_todo_deleted WHERE id = ?", op.taskId)].length > 0;
      let tasks = snapshot.tasks;
      if (op.kind === "restore") {
        if (deleted) txn.sql.exec("DELETE FROM shared_todo_deleted WHERE id = ?", op.taskId);
        tasks = projectTodo(snapshot.tasks, op, new Date().toISOString());
      } else if (!deleted) {
        tasks = projectTodo(snapshot.tasks, op, new Date().toISOString());
      }
      if (op.kind === "delete") txn.sql.exec("INSERT OR IGNORE INTO shared_todo_deleted (id) VALUES (?)", op.taskId);
      txn.sql.exec("INSERT INTO shared_todo_ops (id) VALUES (?)", op.id);
      const next = { revision: snapshot.revision + 1, tasks };
      txn.sql.exec("INSERT OR REPLACE INTO shared_todo_snapshot (id, payload) VALUES (1, ?)", JSON.stringify(next));
      return next;
    });
    const message = JSON.stringify(result);
    for (const socket of this.todoState.getWebSockets()) {
      try { socket.send(message); } catch { /* A disconnected reader must not fail a committed edit. */ }
    }
    return Response.json(result, { headers });
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (message === "ping") socket.send("pong");
    else socket.close(1003, "Read-only task updates");
  }

  webSocketClose(socket: WebSocket) { socket.close(1000, "Connection closed"); }
  webSocketError(socket: WebSocket) { socket.close(1011, "Reconnect to task updates"); }
}
