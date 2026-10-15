import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
vi.mock("cloudflare:workers", () => ({ DurableObject: class { constructor(protected ctx: DurableObjectState, protected env: CloudflareEnv) {} } }));
vi.mock("./lifeos-user-with-calendar-feed", async () => {
  const { LifeOSUser } = await import("./lifeos-user");
  return { LifeOSUserWithCalendarFeed: LifeOSUser };
});
import { LifeOSUserWithSharedTodos } from "./lifeos-user-with-shared-todos";
import type { TodoSnapshot } from "../lib/storage/shared-todos";
import type { LifeChangeProposal, AtomicLifeOSIntent, ApplyLifeChangeProposalResponse } from "@lifeos/commands";
import { createManualCommand } from "../lib/commands/life-change-client";

function service(sockets: Pick<WebSocket, "send">[] = [], env = {} as CloudflareEnv) {
  const db = new DatabaseSync(":memory:");
  const storage = {
    getAlarm: async () => null,
    setAlarm: async () => undefined,
    deleteAlarm: async () => undefined,
    sql: { exec(query: string, ...args: (string | number)[]) {
      if (!args.length && query.includes(";")) { db.exec(query); return []; }
      return db.prepare(query).all(...args);
    } },
    transactionSync<T>(run: () => T) {
      db.exec("BEGIN");
      try { const result = run(); db.exec("COMMIT"); return result; } catch (error) { db.exec("ROLLBACK"); throw error; }
    },
  };
  const worker = new LifeOSUserWithSharedTodos({ storage, getWebSockets: () => sockets } as unknown as DurableObjectState, env);
  const send = (id: string, taskId: string, kind: string, patch: unknown = {}) => worker.fetch(new Request("https://test/shared-todos", { method: "POST", body: JSON.stringify({ id, taskId, kind, patch }) }));
  const read = async () => (await worker.fetch(new Request("https://test/shared-todos"))).json() as Promise<TodoSnapshot>;
  return { send, read, worker, db };
}

describe("shared profile tasks", () => {
  it("recovers Josh's legacy list once, preserving current edits and deletion tombstones", async () => {
    const legacy = service();
    await legacy.send("legacy-a", "task-a", "create", { title: "Existing Josh task" });
    await legacy.send("legacy-b", "task-b", "create", { title: "Deleted Josh task" });
    await legacy.send("legacy-delete-b", "task-b", "delete");
    const fetchLegacy = vi.fn((url: string) => legacy.worker.fetch(new Request(url)));
    const target = service([], { LIFEOS_USERS: { idFromName: (name: string) => name, get: () => ({ fetch: fetchLegacy }) } } as unknown as CloudflareEnv);
    await target.send("current-a", "task-a", "create", { title: "Newer edit in profile" });
    const recover = () => target.worker.fetch(new Request("https://test/shared-todos", { headers: { "x-lifeos-import-josh-todos": "1" } }));
    await recover();
    expect((await target.read()).tasks[0].title).toBe("Newer edit in profile");
    await target.send("old-device-b", "task-b", "import", { title: "Stale deleted task" });
    expect((await target.read()).tasks.map(task => task.id)).toEqual(["task-a"]);
    await legacy.send("late-c", "task-c", "create", { title: "Legacy-only later task" });
    await recover();
    expect(fetchLegacy).toHaveBeenCalledOnce();
    expect((await target.read()).tasks).toHaveLength(1);
  });
  it("keeps other profile lists independent and retries a failed recovery without losing existing tasks", async () => {
    const legacy = service();
    await legacy.send("josh-a", "task-a", "create", { title: "Josh task" });
    const fetchLegacy = vi.fn().mockRejectedValueOnce(new Error("Offline")).mockImplementation((url: string) => legacy.worker.fetch(new Request(url)));
    const target = service([], { LIFEOS_USERS: { idFromName: (name: string) => name, get: () => ({ fetch: fetchLegacy }) } } as unknown as CloudflareEnv);
    await target.send("current-b", "task-b", "create", { title: "Current task" });
    const recover = () => target.worker.fetch(new Request("https://test/shared-todos", { headers: { "x-lifeos-import-josh-todos": "1" } }));
    expect((await recover()).status).toBe(200);
    expect((await target.read()).tasks.map(task => task.title)).toEqual(["Current task"]);
    expect((await recover()).status).toBe(200);
    expect((await target.read()).tasks.map(task => task.title).sort()).toEqual(["Current task", "Josh task"].sort());
    const joel = service();
    expect((await joel.read()).tasks).toEqual([]);
    expect(fetchLegacy).toHaveBeenCalledTimes(2);
  });
  it("preserves the longest supported task identifiers and original completion dates during recovery", async () => {
    const legacy = service();
    const id = "a".repeat(160);
    await legacy.send("legacy-long", id, "create", { title: "Completed existing task", completed: true });
    const original = (await legacy.read()).tasks[0];
    const target = service([], { LIFEOS_USERS: { idFromName: (name: string) => name, get: () => ({ fetch: (url: string) => legacy.worker.fetch(new Request(url)) }) } } as unknown as CloudflareEnv);
    await target.worker.fetch(new Request("https://test/shared-todos", { headers: { "x-lifeos-import-josh-todos": "1" } }));
    expect((await target.read()).tasks[0]).toEqual(original);
  });
  it("automatically restores separate phone and desktop task lists into Josh's original global list", async () => {
    const phone = service();
    const desktop = service();
    await phone.send("phone-a", "phone-task", "create", { title: "Phone homework" });
    await desktop.send("desktop-a", "desktop-task", "create", { title: "Desktop job shift" });
    const sources = new Map([["phone-source", phone], ["desktop-source", desktop]]);
    const env = { LIFEOS_USERS: { idFromName: (name: string) => name, get: (name: string) => ({
      fetch: (url: string) => sources.get(name)!.worker.fetch(new Request(url)),
    }) } } as unknown as CloudflareEnv;
    const global = service([], env);
    const readFrom = (source: string) => global.worker.fetch(new Request("https://test/shared-todos", {
      headers: { "x-lifeos-todo-source-workspace": source },
    }));
    expect((await readFrom("phone-source")).status).toBe(200);
    expect((await readFrom("desktop-source")).status).toBe(200);
    expect((await global.read()).tasks.map(task => task.title).sort()).toEqual(["Desktop job shift", "Phone homework"]);
    expect((await readFrom("phone-source")).status).toBe(200);
    expect((await global.read()).tasks).toHaveLength(2);
    expect((await phone.read()).tasks).toHaveLength(1);
    expect((await desktop.read()).tasks).toHaveLength(1);
  });

  it("preserves divergent same-ID edits as separate recovered copies", async () => {
    const desktop = service();
    await desktop.send("desktop-a", "same-task", "create", { title: "Updated on desktop" });
    const phone = service();
    await phone.send("phone-a", "same-task", "create", { title: "Updated on phone" });
    const env = { LIFEOS_USERS: { idFromName: (name: string) => name, get: () => ({
      fetch: (url: string) => phone.worker.fetch(new Request(url)),
    }) } } as unknown as CloudflareEnv;
    const global = service([], env);
    await global.send("global-a", "same-task", "create", { title: "Updated on desktop" });
    const response = await global.worker.fetch(new Request("https://test/shared-todos", {
      headers: { "x-lifeos-todo-source-workspace": "phone-source" },
    }));
    expect(response.status).toBe(200);
    const tasks = (await global.read()).tasks;
    expect(tasks.map(task => task.title).sort()).toEqual(["Updated on desktop", "Updated on phone"]);
    expect(tasks.find(task => task.title === "Updated on phone")?.id).toMatch(/^recovered:[a-f0-9]{64}$/);
  });

  it("does not discard old tasks when a source is unavailable, and retries on the next request", async () => {
    const phone = service();
    await phone.send("phone-a", "phone-task", "create", { title: "Phone homework" });
    const fetchPrevious = vi.fn().mockRejectedValueOnce(new Error("Network error")).mockImplementation(
      (url: string) => phone.worker.fetch(new Request(url)),
    );
    const env = { LIFEOS_USERS: { idFromName: (name: string) => name, get: () => ({ fetch: fetchPrevious }) } } as unknown as CloudflareEnv;
    const global = service([], env);
    const request = () => global.worker.fetch(new Request("https://test/shared-todos", {
      headers: { "x-lifeos-todo-source-workspace": "phone-source" },
    }));
    expect((await request()).status).toBe(503);
    expect((await global.read()).tasks).toEqual([]);
    expect((await request()).status).toBe(200);
    expect((await global.read()).tasks.map(task => task.title)).toEqual(["Phone homework"]);
  });

  it("pushes the committed snapshot to every connected reader before the write returns", async () => {
    const first = { send: vi.fn() };
    const second = { send: vi.fn() };
    const api = service([first, second]);
    await api.send("a", "task-a", "create", { title: "Live task" });
    const committed = await api.read();
    expect(JSON.parse(first.send.mock.calls[0][0])).toEqual(committed);
    expect(JSON.parse(second.send.mock.calls[0][0])).toEqual(committed);
  });
  it("keeps delivering and saving when one reader disconnects", async () => {
    const disconnected = { send: () => { throw new Error("closed"); } };
    const reader = { send: vi.fn() };
    const api = service([disconnected, reader]);
    expect((await api.send("a", "task-a", "create", { title: "Live task" })).status).toBe(200);
    expect(reader.send).toHaveBeenCalledOnce();
    expect((await api.read()).tasks).toHaveLength(1);
  });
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
    expect((await api.read()).tasks).toEqual([]);
  });
});

describe("one task source for To Do and Calendar", () => {
  it("shares proposal apply and exact Undo with To Do and rejects previews after a concurrent edit", async () => {
    const reader = { send: vi.fn() };
    const api = service([reader]);
    const post = (path: string, body: unknown) => api.worker.fetch(new Request("https://test" + path, { method: "POST", body: JSON.stringify(body) }));
    const propose = async (intent: AtomicLifeOSIntent) => {
      const response = await post("/commands/proposals", { command: createManualCommand(intent, "Test this change.") });
      expect(response.status).toBe(201);
      return response.json() as Promise<LifeChangeProposal>;
    };
    const capture = await propose({ kind: "create_task", task: { title: "Calendar capture", estimatedMinutes: 30 } });
    await post(`/proposals/${capture.id}/apply`, {});
    const original = (await api.read()).tasks[0];
    expect(original.title).toBe("Calendar capture");
    expect(JSON.parse(reader.send.mock.calls.at(-1)![0]).tasks[0]).toEqual(original);
    const deletion = await propose({ kind: "delete_entity", entityType: "task", entityId: original.id });
    const receipt = await (await post(`/proposals/${deletion.id}/apply`, {})).json() as ApplyLifeChangeProposalResponse;
    await api.send("stale-import", original.id, "import", original);
    expect((await api.read()).tasks).toEqual([]);
    await post(`/change-sets/${receipt.changeSetId}/undo`, {});
    expect((await api.read()).tasks).toEqual([original]);
    const reservation = await propose({ kind: "schedule_task", taskId: original.id, window: { start: "2027-01-04T09:00:00Z", end: "2027-01-04T18:00:00Z" }, rules: { dayStartsAt: "09:00", dayEndsAt: "18:00", minimumBreakMinutes: 0, workingWindows: {}, timeZone: "UTC" } });
    await api.send("concurrent-edit", original.id, "update", { title: "Edited on another device" });
    expect((await post(`/proposals/${reservation.id}/apply`, {})).status).toBe(409);
    expect(api.worker.getSnapshot().workSessions).toEqual([]);
  });
  it("uses the same task identity in the workspace, and restores deleted identities", async () => {
    const api = service();
    await api.send("capture", "assignment", "create", { title: "Finish assignment", due: "2026-10-12T12:00:00Z", estimatedMinutes: 30 });
    expect(api.worker.getSnapshot().tasks).toEqual((await api.read()).tasks);
    const revision = api.worker.getWorkspaceRevision();
    await api.send("edit", "assignment", "update", { title: "Updated assignment", due: null });
    expect(api.worker.getSnapshot().tasks[0]).toMatchObject({ id: "assignment", title: "Updated assignment" });
    expect(api.worker.getSnapshot().tasks[0].due).toBeUndefined();
    expect(api.worker.getWorkspaceRevision()).toBeGreaterThan(revision);
    await api.send("delete", "assignment", "delete");
    expect(api.worker.getSnapshot().tasks).toEqual([]);
    await api.send("restore", "assignment", "restore", { title: "Updated assignment" });
    expect(api.worker.getSnapshot().tasks[0].id).toBe("assignment");
  });
  it("migrates existing shared tasks once while preserving newer workspace edits and tombstones", async () => {
    const api = service();
    const task = { id: "old", title: "Existing list task", completed: false, priority: "normal", schedulingType: "flexible", createdAt: "2026-09-01T12:00:00Z", updatedAt: "2026-09-02T12:00:00Z" };
    api.db.prepare("INSERT INTO shared_todo_snapshot (id, payload) VALUES (1, ?)").run(JSON.stringify({ revision: 7, tasks: [task] }));
    expect((await api.read()).tasks).toEqual([task]);
    await api.send("new-edit", "old", "update", { title: "Current edit" });
    await api.read();
    expect(api.worker.getSnapshot().tasks[0].title).toBe("Current edit");
  });
  it("merges explicitly linked pre-shared copies and keeps work history attached", async () => {
    const api = service();
    const base = { completed: false, priority: "normal", schedulingType: "flexible", createdAt: "2026-09-01T12:00:00Z", updatedAt: "2026-09-02T12:00:00Z", notes: "Legacy To Do ID: browser-id" };
    const old = { ...base, id: "calendar-copy", title: "Old copy" };
    const current = { ...base, id: "legacy:browser-id", title: "Current To Do edit", updatedAt: "2026-09-03T12:00:00Z" };
    api.db.prepare("INSERT INTO entities (entity_type, id, payload, updated_at) VALUES ('task', ?, ?, ?)").run(old.id, JSON.stringify(old), old.updatedAt);
    api.db.prepare("INSERT INTO shared_todo_snapshot (id, payload) VALUES (1, ?)").run(JSON.stringify({ revision: 7, tasks: [current] }));
    const session = { id: "history", taskId: old.id, status: "completed", plannedStart: "2026-09-01T12:00:00Z", plannedEnd: "2026-09-01T12:30:00Z", createdAt: old.createdAt, updatedAt: old.updatedAt };
    api.db.prepare("INSERT INTO work_sessions (id, task_id, status, planned_start, planned_end, payload, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(session.id, session.taskId, session.status, session.plannedStart, session.plannedEnd, JSON.stringify(session), session.updatedAt);
    expect((await api.read()).tasks).toEqual([current]);
    expect(api.worker.getSnapshot().workSessions[0]).toEqual({ ...session, taskId: current.id });
    await api.send("stale-copy", old.id, "import", old);
    expect((await api.read()).tasks).toEqual([current]);
  });
  it("cancels planned work when its task is completed but retains execution history", async () => {
    const api = service();
    await api.send("capture", "assignment", "create", { title: "Assignment", estimatedMinutes: 30 });
    for (const status of ["planned", "completed"]) {
      const session = { id: status, taskId: "assignment", status, plannedStart: "2026-10-12T12:00:00Z", plannedEnd: "2026-10-12T12:30:00Z", createdAt: "2026-10-01T12:00:00Z", updatedAt: "2026-10-01T12:00:00Z" };
      api.db.prepare("INSERT INTO work_sessions (id, task_id, status, planned_start, planned_end, payload, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(status, "assignment", status, session.plannedStart, session.plannedEnd, JSON.stringify(session), session.updatedAt);
    }
    await api.send("finish", "assignment", "update", { completed: true });
    expect(api.worker.getSnapshot().workSessions.find(session => session.id === "planned")?.status).toBe("cancelled");
    expect(api.worker.getSnapshot().workSessions.find(session => session.id === "completed")?.status).toBe("completed");
  });
});
