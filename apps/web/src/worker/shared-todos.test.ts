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
  const send = (id: string, taskId: string, kind: string, patch: unknown = {}, notesParts?: string[]) => worker.fetch(new Request("https://test/shared-todos", { method: "POST", body: JSON.stringify({ id, taskId, kind, patch, notesParts }) }));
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

  describe("while a device's old list can't be recovered", () => {
    /** A shared list whose recovery of `phone` fails until `online()` is called. */
    async function outage(prepare?: (global: ReturnType<typeof service>) => Promise<unknown>) {
      const phone = service();
      await phone.send("phone-a", "phone-task", "create", { title: "Phone homework" });
      let reachable = false;
      const fetchPrevious = vi.fn(async (url: string) => {
        if (!reachable) throw new Error("Network error");
        return phone.worker.fetch(new Request(url));
      });
      const reader = { send: vi.fn() };
      const global = service([reader], { LIFEOS_USERS: { idFromName: (name: string) => name, get: () => ({ fetch: fetchPrevious }) } } as unknown as CloudflareEnv);
      await prepare?.(global);
      const headers = { "x-lifeos-todo-source-workspace": "phone-source" };
      const load = async () => {
        const response = await global.worker.fetch(new Request("https://test/shared-todos", { headers }));
        expect(response.status).toBe(200);
        return (await response.json() as TodoSnapshot).tasks;
      };
      const save = async (id: string, taskId: string, kind: string, patch: unknown = {}, notesParts?: string[]) => {
        const response = await global.worker.fetch(new Request("https://test/shared-todos", { method: "POST", headers, body: JSON.stringify({ id, taskId, kind, patch, notesParts }) }));
        expect(response.status).toBe(200);
      };
      return { phone, global, reader, fetchPrevious, load, save, online: () => { reachable = true; } };
    }
    const titles = (tasks: TodoSnapshot["tasks"]) => tasks.map(task => task.title).sort();

    it("keeps reads and writes working, then recovers the old tasks exactly once", async () => {
      const { phone, global, reader, fetchPrevious, load, save, online } = await outage();
      expect(await load()).toEqual([]);
      await save("new", "new-task", "create", { title: "Added meanwhile" });
      await save("edit", "new-task", "update", { completed: true });
      expect(await load()).toMatchObject([{ title: "Added meanwhile", completed: true }]);
      online();
      expect(titles(await load())).toEqual(["Added meanwhile", "Phone homework"]);
      expect(titles(JSON.parse(reader.send.mock.calls.at(-1)![0]).tasks)).toEqual(["Added meanwhile", "Phone homework"]);
      const attempts = fetchPrevious.mock.calls.length;
      await phone.send("phone-late", "late-task", "create", { title: "Not part of the recovery" });
      expect(await load()).toHaveLength(2);
      expect(fetchPrevious).toHaveBeenCalledTimes(attempts);
      expect(global.db.prepare("SELECT * FROM shared_todo_pending_recovery").all()).toEqual([]);
      expect(titles((await phone.read()).tasks)).toContain("Phone homework");
    });
    it("retries when the old list answers with an error or unreadable data", async () => {
      const { fetchPrevious, load, online } = await outage();
      fetchPrevious.mockResolvedValueOnce(new Response(null, { status: 500 }));
      expect(await load()).toEqual([]);
      fetchPrevious.mockResolvedValueOnce(Response.json({ snapshot: null }));
      expect(await load()).toEqual([]);
      online();
      expect(titles(await load())).toEqual(["Phone homework"]);
    });
    it("does not bring back an old task deleted before it was recovered", async () => {
      const { load, save, online } = await outage();
      await save("edit", "phone-task", "update", { title: "Edited, then deleted" });
      await save("delete", "phone-task", "delete");
      online();
      expect(await load()).toEqual([]);
      expect(await load()).toEqual([]);
    });
    it("holds edits to an old task and applies each once when it is recovered", async () => {
      const { load, save, online } = await outage();
      await save("rename", "phone-task", "update", { title: "Phone homework, revised" });
      await save("finish", "phone-task", "update", { completed: true });
      await save("rename", "phone-task", "update", { title: "Phone homework, revised" });
      online();
      expect(await load()).toMatchObject([{ id: "phone-task", title: "Phone homework, revised", completed: true }]);
    });
    it("merges a held notes change into the recovered task instead of replacing its notes", async () => {
      const { phone, global, load, save, online } = await outage();
      await phone.send("phone-notes", "phone-task", "update", { notes: "LifeOS list: academic:cs\nLong essay" });
      await save("move", "phone-task", "update", { notes: "LifeOS list: personal:Calls\nLifeOS order: 1000\nold" }, ["list", "order"]);
      // Kept outside `patch`: a Worker from before this field copies `patch` onto the task.
      const [held] = global.db.prepare("SELECT payload FROM shared_todo_pending_recovery WHERE kind = 'update'").all() as { payload: string }[];
      expect(JSON.parse(held.payload).op).toMatchObject({ notesParts: ["list", "order"] });
      expect(JSON.parse(held.payload).op.patch).toEqual({ notes: "LifeOS list: personal:Calls\nLifeOS order: 1000\nold" });
      online();
      const [task] = await load();
      expect(task.notes).toBe("LifeOS list: personal:Calls\nLifeOS order: 1000\nLong essay");
      expect(task).not.toHaveProperty("notesParts");
    });
    it("does not add a stale copy of a task that was edited in the shared list meanwhile", async () => {
      const { phone, global, load, save, online } = await outage();
      const original = (await phone.read()).tasks[0];
      await save("import:phone-task", "phone-task", "import", original);
      await global.send("other-device", "phone-task", "update", { title: "Edited on the laptop" });
      online();
      expect(titles(await load())).toEqual(["Edited on the laptop"]);
    });
    it("does not add a stale copy of a task the shared list already had", async () => {
      const shared = { title: "Phone homework", createdAt: "2026-10-01T12:00:00Z" };
      const { phone, global, load, online } = await outage(list => list.send("shared", "same-task", "import", shared));
      await phone.send("phone-same", "same-task", "import", shared);
      await load();
      await global.send("other-device", "same-task", "update", { title: "Edited on the laptop" });
      online();
      expect(titles(await load())).toEqual(["Edited on the laptop", "Phone homework"]);
      expect((await global.read()).tasks.map(task => task.id).sort()).toEqual(["phone-task", "same-task"]);
    });
    it("replaces an untouched browser import with the newer recovered task", async () => {
      const { phone, load, save, online } = await outage();
      await phone.send("phone-b", "legacy:old", "create", { title: "Renamed since", completed: true });
      await save("browser-import", "legacy:old", "import", { title: "Original browser text" });
      expect(titles(await load())).toEqual(["Original browser text"]);
      online();
      expect(titles(await load())).toEqual(["Phone homework", "Renamed since"]);
    });
    it("does not add a stale copy when a re-added task was finished meanwhile", async () => {
      // Browser re-imports carry no createdAt, and a replayed create gets a new one.
      for (const kind of ["import", "create"]) {
        const { load, save, online } = await outage();
        await save("again", "phone-task", kind, { title: "Phone homework" });
        await save("finish", "phone-task", "update", { completed: true });
        online();
        expect(await load()).toMatchObject([{ id: "phone-task", completed: true }]);
      }
    });
    it("applies an edit held before the task was re-added", async () => {
      const { load, save, online } = await outage();
      await save("finish", "phone-task", "update", { completed: true });
      await save("again", "phone-task", "import", { title: "Phone homework" });
      await save("rename", "phone-task", "update", { title: "Renamed" });
      online();
      expect(await load()).toMatchObject([{ id: "phone-task", title: "Renamed", completed: true }]);
    });
    it("keeps only the restored task after a delete and Undo", async () => {
      const { load, save, online } = await outage();
      await save("finish", "phone-task", "update", { completed: true });
      await save("delete", "phone-task", "delete");
      await save("undo", "phone-task", "restore", { title: "Phone homework", completed: true, completedAt: "2026-12-01T12:00:00Z" });
      online();
      expect(await load()).toMatchObject([{ id: "phone-task", completed: true, completedAt: "2026-12-01T12:00:00Z" }]);
    });
    it("cancels planned work when a re-added task turns out to be finished", async () => {
      const { phone, global, load, save, online } = await outage();
      await phone.send("phone-finish", "phone-task", "update", { completed: true });
      await save("again", "phone-task", "import", { title: "Phone homework" });
      const session = { id: "planned", taskId: "phone-task", status: "planned", plannedStart: "2026-12-30T12:00:00Z", plannedEnd: "2026-12-30T12:30:00Z", createdAt: "2026-12-01T12:00:00Z", updatedAt: "2026-12-01T12:00:00Z" };
      global.db.prepare("INSERT INTO work_sessions (id, task_id, status, planned_start, planned_end, payload, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(session.id, session.taskId, session.status, session.plannedStart, session.plannedEnd, JSON.stringify(session), session.updatedAt);
      online();
      expect(await load()).toMatchObject([{ id: "phone-task", completed: true }]);
      expect(global.worker.getSnapshot().workSessions[0].status).toBe("cancelled");
    });
    it("serves the list when the old one never answers", async () => {
      const { fetchPrevious, load, online } = await outage();
      vi.useFakeTimers();
      try {
        fetchPrevious.mockReturnValueOnce(new Promise<Response>(() => undefined));
        const waiting = load();
        await vi.advanceTimersByTimeAsync(3000);
        expect(await waiting).toEqual([]);
      } finally { vi.useRealTimers(); }
      online();
      expect(titles(await load())).toEqual(["Phone homework"]);
    });
    describe("and another device recovers first", () => {
      /** Phone and laptop both hold `same`; only the laptop's list can be read at first. */
      async function twoDevices(phoneTask: object, laptopTask: object) {
        const devices = { phone: service(), laptop: service() };
        await devices.phone.send("phone-a", "same", "import", phoneTask);
        await devices.laptop.send("laptop-a", "same", "import", laptopTask);
        let phoneReachable = false;
        const global = service([], { LIFEOS_USERS: { idFromName: (name: string) => name, get: (name: "phone" | "laptop") => ({ fetch: async (url: string) => {
          if (name === "phone" && !phoneReachable) throw new Error("Network error");
          return devices[name].worker.fetch(new Request(url));
        } }) } } as unknown as CloudflareEnv);
        const from = async (source: string, op?: object) => {
          const response = await global.worker.fetch(new Request("https://test/shared-todos", { headers: { "x-lifeos-todo-source-workspace": source }, ...(op ? { method: "POST", body: JSON.stringify(op) } : {}) }));
          expect(response.status).toBe(200);
          return (await response.json() as TodoSnapshot).tasks;
        };
        return { from, online: () => { phoneReachable = true; } };
      }
      const createdAt = "2026-10-01T12:00:00Z";

      it("does not add a stale copy of a task that came from the other device and was edited", async () => {
        const { from, online } = await twoDevices({ title: "Essay", createdAt }, { title: "Essay", createdAt });
        await from("phone");
        await from("laptop");
        await from("laptop", { id: "edit", taskId: "same", kind: "update", patch: { title: "Essay, final" } });
        online();
        expect(titles(await from("phone"))).toEqual(["Essay, final"]);
      });
      it("keeps both devices' versions even when a re-added copy looks untouched", async () => {
        const { from, online } = await twoDevices({ title: "Phone version", createdAt }, { title: "Laptop version", createdAt });
        await from("phone", { id: "again", taskId: "same", kind: "import", patch: { title: "Laptop version", createdAt } });
        await from("laptop");
        online();
        expect(titles(await from("phone"))).toEqual(["Laptop version", "Phone version"]);
      });
    });
    it("keeps both versions when an import and the recovered task were each edited", async () => {
      const { phone, load, save, online } = await outage();
      await phone.send("phone-b", "legacy:old", "create", { title: "Renamed since" });
      await save("browser-import", "legacy:old", "import", { title: "Original browser text" });
      await save("edit", "legacy:old", "update", { title: "Edited meanwhile" });
      online();
      expect(titles(await load())).toEqual(["Edited meanwhile", "Phone homework", "Renamed since"]);
    });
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
  it("merges list, order and text changes from stale devices, once each", async () => {
    const api = service();
    await api.send("a", "task-a", "create", { title: "Math", notes: "LifeOS list: personal\nLifeOS order: 1000\nold" });
    await api.send("text", "task-a", "update", { notes: "LifeOS list: personal\nLifeOS order: 1000\nEssay" }, ["text"]);
    const move = () => api.send("move", "task-a", "update", { notes: "LifeOS list: personal:Calls\nLifeOS order: 1000\nold" }, ["list"]);
    expect((await move()).status).toBe(200);
    const merged = "LifeOS list: personal:Calls\nLifeOS order: 1000\nEssay";
    expect((await api.read()).tasks[0].notes).toBe(merged);
    expect((await api.read()).tasks[0]).not.toHaveProperty("notesParts");
    await api.send("back", "task-a", "update", { notes: "LifeOS list: personal\nold" }, ["list"]);
    await move();
    expect((await api.read()).tasks[0].notes).toBe(merged.replace("personal:Calls", "personal"));
    // A phone from before the field still replaces the whole text.
    await api.send("old-phone", "task-a", "update", { notes: "LifeOS list: academic:cs\nold" });
    expect((await api.read()).tasks[0].notes).toBe("LifeOS list: academic:cs\nold");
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
  it("accepts the longest notes a device can queue", async () => {
    const api = service();
    const notes = "\u0001".repeat(20_000);
    expect((await api.send("a", "task-a", "create", { title: "Pasted log", notes })).status).toBe(200);
    expect((await api.read()).tasks[0].notes).toBe(notes);
    expect((await api.send("b", "task-a", "update", { notes: "x".repeat(200_000) })).status).toBe(413);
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
