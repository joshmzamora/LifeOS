import { LifeOSUserWithCalendarFeed } from "./lifeos-user-with-calendar-feed";
import { parseTodoOperation, projectTodo, type TodoSnapshot } from "../lib/storage/shared-todos";

export class LifeOSUserWithSharedTodos extends LifeOSUserWithCalendarFeed {
  private readonly todoStorage: DurableObjectStorage;
  private readonly todoState: DurableObjectState;
  constructor(state: DurableObjectState, env: CloudflareEnv) {
    super(state, env);
    this.todoStorage = state.storage;
    this.todoState = state;
    state.storage.sql.exec(`CREATE TABLE IF NOT EXISTS shared_todo_ops (id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS shared_todo_deleted (id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS shared_todo_snapshot (id INTEGER PRIMARY KEY, payload TEXT NOT NULL);`);
  }
  private readTodos(): TodoSnapshot {
    const row = [...this.todoStorage.sql.exec<{ payload: string }>("SELECT payload FROM shared_todo_snapshot WHERE id = 1")][0];
    return row ? JSON.parse(row.payload) as TodoSnapshot : { revision: 0, tasks: [] };
  }
  async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname === "/shared-todos/live") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response(null, { status: 426 });
      const pair = new WebSocketPair();
      this.todoState.acceptWebSocket(pair[1]);
      pair[1].send(JSON.stringify(this.readTodos()));
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (new URL(request.url).pathname !== "/shared-todos") return super.fetch(request);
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
