import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
vi.mock("./lifeos-user-with-calendar-feed", () => ({ LifeOSUserWithCalendarFeed: class { async fetch() { return new Response(null, { status: 404 }); } } }));
import { LifeOSUserWithSharedTodos } from "./lifeos-user-with-shared-todos";
import type { TodoSnapshot } from "../lib/storage/shared-todos";

function service() {
  const db = new DatabaseSync(":memory:");
  const storage = {
    sql: { exec(query: string, ...args: (string | number)[]) {
      if (!args.length && query.includes(";")) { db.exec(query); return []; }
      return db.prepare(query).all(...args);
    } },
    transactionSync<T>(run: () => T) {
      db.exec("BEGIN");
      try { const result = run(); db.exec("COMMIT"); return result; } catch (error) { db.exec("ROLLBACK"); throw error; }
    },
  };
  const worker = new LifeOSUserWithSharedTodos({ storage } as unknown as DurableObjectState, {} as CloudflareEnv);
  const send = (id: string, taskId: string, kind: string, patch: unknown = {}) => worker.fetch(new Request("https://test/shared-todos", { method: "POST", body: JSON.stringify({ id, taskId, kind, patch }) }));
  const read = async () => (await worker.fetch(new Request("https://test/shared-todos"))).json() as Promise<TodoSnapshot>;
  return { send, read };
}

describe("shared Josh tasks", () => {
  it("combines two installations without whole-list overwrites", async () => {
    const api = service();
    await Promise.all([api.send("a", "task-a", "import", { title: "Math" }), api.send("b", "task-b", "import", { title: "Read" })]);
    expect((await api.read()).tasks.map((task: { title: string }) => task.title)).toEqual(["Math", "Read"]);
  });
  it("retries the same operation without duplicates or revision changes", async () => {
    const api = service();
    const first = await (await api.send("create-a", "task-a", "create", { title: "Math" })).json();
    const retry = await (await api.send("create-a", "task-a", "create", { title: "Math" })).json();
    expect(retry).toEqual(first);
  });
  it("preserves a title edit when another browser checks the task off", async () => {
    const api = service();
    await api.send("a", "task-a", "create", { title: "Math" });
    await api.send("b", "task-a", "update", { title: "Math homework" });
    await api.send("c", "task-a", "update", { completed: true });
    expect((await api.read()).tasks[0]).toMatchObject({ title: "Math homework", completed: true });
  });
  it("does not resurrect deleted tasks from an old device or late update", async () => {
    const api = service();
    await api.send("a", "task-a", "create", { title: "Math" });
    await api.send("b", "task-a", "delete");
    await api.send("c", "task-a", "import", { title: "Old math" });
    await api.send("d", "task-a", "update", { title: "Late edit" });
    expect((await api.read()).tasks).toEqual([]);
  });
  it("never overwrites shared edits with an older device import", async () => {
    const api = service();
    await api.send("a", "task-a", "create", { title: "Math" });
    await api.send("b", "task-a", "update", { title: "Revised math" });
    await api.send("c", "task-a", "import", { title: "Old math", completed: false });
    expect((await api.read()).tasks[0].title).toBe("Revised math");
  });
  it("rejects invalid task input without changing the list", async () => {
    const api = service();
    expect((await api.send("a", "task-a", "create", { title: " " })).status).toBe(400);
    expect((await api.read()).revision).toBe(0);
  });
});
