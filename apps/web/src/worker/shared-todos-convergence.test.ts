import type { Task } from "@lifeos/core";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
vi.mock("cloudflare:workers", () => ({ DurableObject: class { constructor(protected ctx: DurableObjectState, protected env: CloudflareEnv) {} } }));
vi.mock("./lifeos-user-with-calendar-feed", async () => {
  const { LifeOSUser } = await import("./lifeos-user");
  return { LifeOSUserWithCalendarFeed: LifeOSUser };
});
import { LifeOSUserWithSharedTodos } from "./lifeos-user-with-shared-todos";
import { projectTodo, type TodoOperation, type TodoSnapshot } from "../lib/storage/shared-todos";
import { queueTodoOperation, readPendingTodoOperations, removeQueuedTodoOperation } from "../lib/todos/todo-local-store";
import { buildTodoTaskModel, personalTodoList, todoDetailNotes, todoHumanNotes, todoMoveChanges, todoPlacedNotes, todoSavedList, todoTasksInList, type TodoList } from "../lib/todos/simple-todo-model";

/** Random devices edit, drag and move tasks while offline, lose requests and answers, and
 * replay them. What the Worker ends up with is compared, line by line, with a model that
 * applies only what each person changed, in the order the Worker took the changes. */

const NOW = "2026-12-24T00:00:00.000Z";
const LISTS: TodoList[] = ["personal", personalTodoList("Calls & mail"), "academic:cs"];
/** Saved text from older versions, including lines out of place and lists nobody knows. */
const SAVED_NOTES = [
  undefined, "", "plain", "LifeOS list: personal\nLifeOS order: 1000\nLegacy To Do ID: 7\none\n\n  two",
  "text first\nLifeOS order: 2000\nLifeOS list: personal", "LifeOS list: future:zz\nkeep", "LifeOS order: 1500\nunmarked ",
  "LifeOS list: academic:cs\nLifeOS list: personal\ntwice", "LifeOS list: personal\nLifeOS order: \r\nwindows\r\nlines",
];

function random(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  return { chance: (share: number) => next() < share, pick: <T>(items: readonly T[]) => items[Math.floor(next() * items.length)] };
}

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() { return items.size; }, clear: () => items.clear(), key: index => [...items.keys()][index] ?? null,
    getItem: key => items.get(key) ?? null, setItem: (key, value) => { items.set(key, value); }, removeItem: key => { items.delete(key); },
  };
}

function sharedList() {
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
  const worker = new LifeOSUserWithSharedTodos({ storage, getWebSockets: () => [] } as unknown as DurableObjectState, {} as CloudflareEnv);
  return async (op?: TodoOperation): Promise<TodoSnapshot> => {
    const response = await worker.fetch(new Request("https://test/shared-todos", op ? { method: "POST", body: JSON.stringify(op) } : {}));
    expect(response.status).toBe(200);
    return response.json();
  };
}

interface Lines { list: string[]; order: string[]; legacy: string[]; text: string }
function split(notes = ""): Lines {
  const lines = notes.split("\n");
  const starting = (prefix: string) => lines.filter(line => line.startsWith(prefix));
  const [list, order, legacy] = [starting("LifeOS list: "), starting("LifeOS order: "), starting("Legacy To Do ID: ")];
  return { list, order, legacy, text: lines.filter(line => ![...list, ...order, ...legacy].includes(line)).join("\n") };
}
const listOf = (lines: Lines) => lines.list[0]?.slice("LifeOS list: ".length).trim() ?? "personal";

async function simulate(seed: number, options: { oldApps: boolean; oldWorker: boolean }) {
  const { chance, pick } = random(seed);
  const request = sharedList();
  const wanted = new Map<string, Lines & { title: string; completed: boolean }>();
  const taken = new Set<string>();
  let count = 0;

  const commit = async (op: TodoOperation, rolledBack: boolean) => {
    // An app or Worker from before `notesParts` ignores it, exactly as if it was not sent.
    const { notesParts, ...before } = op;
    const snapshot = await request(rolledBack ? before : op);
    if (taken.has(op.id)) return snapshot;
    taken.add(op.id);
    if (op.kind === "delete") wanted.delete(op.taskId);
    if (op.kind === "create") wanted.set(op.taskId, { ...split(op.patch.notes), title: op.patch.title!, completed: false });
    const task = wanted.get(op.taskId);
    if (op.kind !== "update" || !task) return snapshot;
    if (op.patch.title !== undefined) task.title = op.patch.title;
    if (op.patch.completed !== undefined) task.completed = op.patch.completed;
    if (op.patch.notes === undefined) return snapshot;
    const sent = split(op.patch.notes);
    if (rolledBack || !notesParts) Object.assign(task, sent);
    else {
      if (notesParts.includes("order") && (notesParts.includes("list") || listOf(sent) === listOf(task))) task.order = sent.order;
      if (notesParts.includes("list")) task.list = sent.list;
      if (notesParts.includes("text")) task.text = sent.text;
    }
    return snapshot;
  };

  for (const notes of SAVED_NOTES) {
    const id = `task-${count++}`;
    await commit({ id: `seed-${id}`, taskId: id, kind: "create", patch: { title: id, notes } }, false);
  }
  const start = await request();
  const devices = [0, 1, 2].map(index => ({ storage: memoryStorage(), base: start, old: options.oldApps && index === 0 }));
  type Device = typeof devices[number];
  const view = (device: Device): Task[] => readPendingTodoOperations(device.storage)
    .reduce((tasks, op) => projectTodo(tasks, device.old ? { ...op, notesParts: undefined } : op, NOW), device.base.tasks);
  const queue = (device: Device, kind: TodoOperation["kind"], taskId: string, patch: TodoOperation["patch"], notesParts?: TodoOperation["notesParts"]) => {
    count += 1;
    queueTodoOperation(device.storage, { id: `op-${count}`, queuedAt: count, taskId, kind, patch, ...(notesParts && !device.old ? { notesParts } : {}) });
  };

  const edit = (device: Device) => {
    const tasks = view(device);
    const task = pick(tasks);
    if (!task || chance(0.05)) { const id = `task-${count}`; queue(device, "create", id, { title: id, notes: `LifeOS list: ${pick(LISTS)}` }); return; }
    if (chance(0.03)) { queue(device, "delete", task.id, {}); return; }
    if (chance(0.1)) { queue(device, "update", task.id, { title: `title ${count}` }); return; }
    if (chance(0.1)) { queue(device, "update", task.id, { completed: !task.completed }); return; }
    if (chance(0.3)) {
      const text = pick([`words ${count}`, `one ${count}\n\ntwo`, "", `LifeOS order: 7\ntyped ${count}`]);
      queue(device, "update", task.id, { notes: todoDetailNotes(task, todoSavedList(task), text) }, ["text"]);
      return;
    }
    const list = pick(LISTS);
    if (chance(0.3)) { queue(device, "update", task.id, { notes: todoDetailNotes(task, list, todoHumanNotes(task)) }, ["list"]); return; }
    const model = buildTodoTaskModel(tasks);
    if (task.completed || !LISTS.some(value => todoTasksInList(model, value).includes(task))) return;
    const target = todoTasksInList(model, list).filter(item => item !== task);
    target.splice(pick([0, target.length, ...target.keys()]), 0, task);
    if (device.old) {
      target.forEach((item, index) => queue(device, "update", item.id, { notes: todoPlacedNotes(item, list, (index + 1) * 1000) }));
      return;
    }
    for (const { id, notes, parts } of todoMoveChanges(target, task, list)) queue(device, "update", id, { notes }, parts);
    expect(todoTasksInList(buildTodoTaskModel(view(device)), list).map(item => item.id), `seed ${seed}: dropped where it was put`).toEqual(target.map(item => item.id));
  };

  let rolledBack = false;
  const send = async (device: Device, reliable = false) => {
    const op = readPendingTodoOperations(device.storage)[0];
    if (!op) { device.base = await request(); return; }
    if (!reliable && chance(0.15)) return;
    const snapshot = await commit(op, rolledBack || device.old);
    if (!reliable && chance(0.15)) return;
    device.base = snapshot;
    removeQueuedTodoOperation(device.storage, op.id);
  };

  for (let step = 0; step < 90; step += 1) {
    const device = pick(devices);
    if (options.oldWorker && chance(0.05)) rolledBack = !rolledBack;
    if (chance(0.5)) edit(device);
    else for (let sends = pick([1, 2, 8]); sends > 0; sends -= 1) await send(device);
  }
  for (const device of devices) while (readPendingTodoOperations(device.storage).length) await send(device, true);
  for (const device of devices) await send(device, true);

  const saved = await request();
  expect(new Map(saved.tasks.map(({ id, title, completed, notes }) => [id, { ...split(notes), title, completed }])), `seed ${seed}`).toEqual(wanted);
  for (const device of devices) expect(view(device), `seed ${seed}`).toEqual(saved.tasks);
}

describe("changes made on several devices, replayed in any order", () => {
  it.each([
    ["current apps and Worker", { oldApps: false, oldWorker: false }],
    ["an app from before partial notes changes", { oldApps: true, oldWorker: false }],
    ["a Worker rolled back and forth", { oldApps: false, oldWorker: true }],
    ["both", { oldApps: true, oldWorker: true }],
  ])("saves only what each person changed: %s", async (_name, options) => {
    for (let seed = 1; seed <= 25; seed += 1) await simulate(seed, options);
  }, 60_000);
});
