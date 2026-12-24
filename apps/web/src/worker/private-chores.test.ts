import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
vi.mock("cloudflare:workers", () => ({ DurableObject: class { constructor(protected ctx: DurableObjectState, protected env: CloudflareEnv) {} } }));
import type { AtomicLifeOSIntent, LifeChangeProposal, LifeOSCommand } from "@lifeos/commands";
import type { LifeOSSnapshot, Task } from "@lifeos/core";
import { createManualCommand } from "../lib/commands/life-change-client";
import { buildChoreNotes, choreTaskInput, choreMeta, type ChoreFrequency } from "../lib/todos/chore-model";
import { choreDoneIntent } from "../lib/todos/finish-chore";
import { LifeOSUser } from "./lifeos-user";

/** A private workspace on real SQLite. */
function workspace() {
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
  const worker = new LifeOSUser({ storage } as unknown as DurableObjectState, {} as CloudflareEnv);
  const post = (path: string, body: unknown) => worker.fetch(new Request(`https://test${path}`, { method: "POST", body: JSON.stringify(body) }));
  const send = async (command: LifeOSCommand) => {
    const proposal = await (await post("/commands/proposals", { command })).json() as LifeChangeProposal;
    const response = await post(`/proposals/${proposal.id}/apply`, {});
    expect(response.status).toBe(200);
  };
  const change = (intent: AtomicLifeOSIntent, receivedAt?: string) => send(createManualCommand(intent, "Change a chore.", { receivedAt }));
  const add = async (title: string, frequency: ChoreFrequency, due: string, at?: string) => {
    await change({ kind: "create_task", task: { title, due, priority: "normal", schedulingType: "flexible", notes: buildChoreNotes({ scope: "personal", frequency, assignee: "josh" }) } }, at);
    return worker.getSnapshot().tasks.find((task) => task.title === title)!;
  };
  const rounds = (title: string) => worker.getSnapshot().tasks.filter((task) => task.title === title).map((task) => `${task.completed ? "done" : "open"} ${task.due?.slice(0, 10)}`).sort();
  /** What the app reads when it opens. */
  const open = async () => (await (await worker.fetch(new Request("https://test/snapshot"))).json() as LifeOSSnapshot).tasks;
  const find = (id: string) => worker.getSnapshot().tasks.find((task) => task.id === id)!;
  const openRound = (title: string) => worker.getSnapshot().tasks.find((task) => task.title === title && !task.completed)!;
  return { send, change, add, rounds, open, find, openRound };
}

const DUE = "2026-12-25T02:00:00.000Z";
const NOW = new Date("2026-12-24T18:00:00.000Z");

describe("finishing a repeating private chore", () => {
  it("saves the chore and one next round together, however often and from wherever it is sent", async () => {
    const api = workspace();
    const chore = await api.add("Towels", "weekly", DUE);
    const command = createManualCommand(choreDoneIntent(chore, true, NOW), "Finish.");
    await api.send(command);
    // The reply was lost and the same change is sent again.
    await api.send(command);
    // Another device still showed it open.
    await api.change(choreDoneIntent(chore, true, new Date("2026-12-26T18:00:00.000Z")));
    expect(api.rounds("Towels")).toEqual(["done 2026-12-25", expect.stringMatching(/^open 2027-01-0[12]$/)]);
    expect(api.find(chore.id).completedAt).toBe(command.receivedAt);
  });

  it("takes the next round back with the chore, and adds it again the next time", async () => {
    const api = workspace();
    const chore = await api.add("Towels", "weekly", DUE);
    await api.change(choreDoneIntent(chore, true, NOW));
    await api.change(choreDoneIntent(api.find(chore.id), false));
    expect(api.rounds("Towels")).toEqual(["open 2026-12-25"]);
    await api.change(choreDoneIntent(api.find(chore.id), true, NOW));
    expect(api.rounds("Towels")).toHaveLength(2);
  });

  it("doesn't let an old undo clear a completion made since", async () => {
    const api = workspace();
    const chore = await api.add("Towels", "weekly", DUE);
    await api.change(choreDoneIntent(chore, true, NOW), "2026-12-24T18:00:00.000Z");
    const undo = choreDoneIntent(api.find(chore.id), false);
    await api.change(undo);
    await api.change(choreDoneIntent(api.find(chore.id), true, NOW), "2026-12-24T19:00:00.000Z");
    await api.change(undo);
    expect(api.rounds("Towels")).toEqual(["done 2026-12-25", expect.stringContaining("open")]);
  });

  it("leaves a next round someone removed on purpose alone", async () => {
    const api = workspace();
    const chore = await api.add("Towels", "weekly", DUE);
    await api.change(choreDoneIntent(chore, true, NOW));
    const next = (await api.open()).find((task) => !task.completed)!;
    await api.change({ kind: "delete_entity", entityType: "task", entityId: next.id });
    await api.change(choreDoneIntent(chore, true, NOW));
    expect(api.rounds("Towels")).toEqual(["done 2026-12-25"]);
  });

  it("adds nothing after a one-off", async () => {
    const api = workspace();
    const chore = await api.add("Fix door", "once", DUE);
    await api.change(choreDoneIntent(chore, true, NOW));
    expect(api.rounds("Fix door")).toEqual(["done 2026-12-25"]);
  });
});

describe("chores that lost their next round before the two were saved together", () => {
  const LONG_AGO = "2026-12-10T18:00:00.000Z";
  /** What earlier versions sent: the check, then a new task. */
  const oldFinish = async (api: ReturnType<typeof workspace>, chore: Task, next: boolean) => {
    await api.change({ kind: "set_task_status", taskId: chore.id, status: "completed" }, LONG_AGO);
    if (next) await api.change({ kind: "create_task", task: choreTaskInput(chore, choreMeta(chore), "2026-12-18T02:00:00.000Z") }, LONG_AGO);
  };

  it("brings the round back once, on the day it was due", async () => {
    const api = workspace();
    const chore = await api.add("Towels", "weekly", "2026-12-11T02:00:00.000Z", "2026-12-08T18:00:00.000Z");
    await oldFinish(api, chore, false);
    const [next] = (await api.open()).filter((task) => !task.completed);
    // 8 PM in Dallas a week after December 10.
    expect(next).toMatchObject({ title: "Towels", due: "2026-12-18T02:00:00.000Z", notes: chore.notes });
    await api.change({ kind: "delete_entity", entityType: "task", entityId: next.id });
    expect((await api.open()).filter((task) => !task.completed)).toEqual([]);
  });

  it("leaves chores alone that were ended, renamed, one-offs, or still being saved", async () => {
    const api = workspace();
    const at = "2026-12-08T18:00:00.000Z";
    const ended = await api.add("Ended", "weekly", DUE, at);
    await oldFinish(api, ended, true);
    await api.change({ kind: "delete_entity", entityType: "task", entityId: api.openRound("Ended").id });
    const renamed = await api.add("Renamed", "weekly", DUE, at);
    await oldFinish(api, renamed, true);
    await api.change({ kind: "delete_entity", entityType: "task", entityId: api.openRound("Renamed").id });
    await api.change({ kind: "update_task", taskId: renamed.id, patch: { title: "New name" } });
    await oldFinish(api, await api.add("One-off", "once", DUE, at), false);
    const before = api.rounds("Ended").concat(api.rounds("New name"), api.rounds("One-off"));
    await api.open();
    expect(api.rounds("Ended").concat(api.rounds("New name"), api.rounds("One-off"))).toEqual(before);

    const saving = workspace();
    await saving.change({ kind: "set_task_status", taskId: (await saving.add("Just now", "weekly", DUE)).id, status: "completed" });
    await saving.open();
    expect(saving.rounds("Just now")).toEqual(["done 2026-12-25"]);
  });
});
