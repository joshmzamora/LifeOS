import type { Task } from "@lifeos/core";
import { describe, expect, it, vi } from "vitest";
import {
  buildTodoTaskModel,
  todoDueState,
  todoListMarker,
  todoListPacing,
  todoListPacingLabel,
  todoMatchesFocus,
  todoOpenSummary,
  todoHumanNotes,
  mergeTodoNotes,
  todoMoveChanges,
  todoCourseName,
  namedTodoCourseId,
  todoPlacedNotes,
  todoTaskList,
  personalTodoList,
  personalTodoListNames,
  todoTasksInList,
} from "./simple-todo-model";

function task(id: string, patch: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    completed: false,
    priority: "normal",
    schedulingType: "flexible",
    createdAt: "2026-10-01T12:00:00.000Z",
    updatedAt: "2026-10-01T12:00:00.000Z",
    ...patch,
  };
}

describe("simple todo model", () => {
  it("counts deadline filters in the same task scope as the rendered lists", () => {
    const now = new Date(2026, 9, 8, 12).getTime();
    const due = new Date(2026, 9, 7, 12).toISOString();
    const tasks = [
      task("personal", { due }),
      task("class", { due, notes: todoListMarker("academic:old-class") }),
      task("unknown", { due, notes: "LifeOS list: legacy-calendar" }),
      task("done", { due, completed: true }),
    ];
    expect(tasks.filter(item => todoMatchesFocus(item, "all", now)).length).toBe(buildTodoTaskModel(tasks).openCount);
    expect(tasks.filter(item => todoMatchesFocus(item, "overdue", now)).map(item => item.id)).toEqual(["personal", "class"]);
    expect(todoTaskList(tasks[2])).toBeNull();
  });
  it("keeps named personal lists separate and recovers their names from synced tasks", () => {
    const list = personalTodoList("  Work & research 🛠  ");
    const tasks = [task("default"), task("work", { notes: todoListMarker(list) }), task("done", { notes: todoListMarker(list), completed: true })];
    const model = buildTodoTaskModel(tasks);
    expect(model.personal.map(item => item.id)).toEqual(["default"]);
    expect(todoTasksInList(model, list).map(item => item.id)).toEqual(["work"]);
    expect(model.personalOpenCount).toBe(2);
    expect(model.openCount).toBe(2);
    expect(model.completed.map(item => item.id)).toEqual(["done"]);
    expect(personalTodoListNames(tasks, ["Shopping"])).toEqual(["Shopping", "Work & research 🛠"]);
    expect(todoTaskList(task("empty", { notes: "LifeOS list: personal:" }))).toBeNull();
  });

  it("keeps unmarked legacy tasks personal and recognizes academic lists", () => {
    expect(todoTaskList(task("plain"))).toBe("personal");
    expect(todoTaskList(task("personal", { notes: todoListMarker("personal") }))).toBe("personal");
    expect(todoTaskList(task("physics", { notes: todoListMarker("academic:phys-2325") }))).toBe("academic:phys-2325");
    expect(todoTaskList(task("future", { notes: "LifeOS list: someday" }))).toBeNull();
  });

  it("rewrites list and order metadata without deleting human notes", () => {
    const notes = todoPlacedNotes(task("a", {
      notes: "LifeOS list: academic:old\nLifeOS order: 500\nBring calculator",
    }), "personal", 2000);

    expect(notes).toBe("LifeOS list: personal\nLifeOS order: 2000\nBring calculator");
  });

  it("keeps blank lines between paragraphs of a task's notes when it is reordered", () => {
    const original = task("a", { notes: "LifeOS list: personal\nBring calculator\n\nAsk about the curve" });
    const moved = task("a", { notes: todoPlacedNotes(original, "personal", 1000) });
    expect(todoHumanNotes(moved)).toBe("Bring calculator\n\nAsk about the curve");
    // Repeated moves replace the metadata rather than piling up lines.
    expect(todoPlacedNotes(moved, "personal", 1000)).toBe(moved.notes);
    expect(todoPlacedNotes(task("b"), "personal", 1000)).toBe("LifeOS list: personal\nLifeOS order: 1000");
  });

  it("reads a class name back from its ID", () => {
    for (const name of ["Organic Chemistry", "C++ & C#", "数学", "50% lab"]) expect(todoCourseName(namedTodoCourseId(` ${name} `))).toBe(name);
    expect(todoCourseName("custom-c-c-mjk3x2a1")).toBe("C c");
    expect(todoCourseName("phys-2325")).toBe("phys-2325");
    expect(todoCourseName("name:%")).toBe("name:%");
  });

  it("merges only the named parts of notes and leaves every other saved line alone", () => {
    const saved = "Bring calculator\n\nLifeOS order: 5\nLifeOS list: future:zz\nLegacy To Do ID: 7\n  Ask  ";
    const sent = "LifeOS list: personal\nLifeOS order: 9\nLegacy To Do ID: 8\nstale";
    expect(mergeTodoNotes(saved, sent, ["list"])).toBe("LifeOS list: personal\nBring calculator\n\nLifeOS order: 5\nLegacy To Do ID: 7\n  Ask  ");
    expect(mergeTodoNotes(saved, sent, ["text"])).toBe("LifeOS order: 5\nLifeOS list: future:zz\nLegacy To Do ID: 7\nstale");
    expect(mergeTodoNotes(saved, sent, ["list", "order", "text"])).toBe("LifeOS list: personal\nLifeOS order: 9\nLegacy To Do ID: 7\nstale");
    // An unmarked task stays unmarked, and clearing notes leaves only what the app keeps there.
    expect(mergeTodoNotes("old", "LifeOS list: personal\nLifeOS order: 9\nold", ["order"])).toBe("LifeOS order: 9\nold");
    expect(mergeTodoNotes("old", "LifeOS list: personal", ["text"])).toBe("");
    expect(mergeTodoNotes(undefined, "LifeOS list: personal\nLifeOS order: 9", ["order"])).toBe("LifeOS order: 9");
  });

  it("drops an order chosen for a list the task has since left", () => {
    const moved = "LifeOS list: personal:Calls\nLifeOS order: 4000\nnew";
    expect(mergeTodoNotes(moved, "LifeOS list: personal\nLifeOS order: 1000\nold", ["order"])).toBe(moved);
    expect(mergeTodoNotes(undefined, "LifeOS list: personal:Calls\nLifeOS order: 1000", ["order"])).toBeUndefined();
  });

  it("keeps the saved notes when a merge would make them too long to save", () => {
    const long = "x".repeat(19_995);
    expect(mergeTodoNotes(long, "LifeOS list: personal:Calls\nold", ["list"])).toBe(long);
  });

  describe("moving a task", () => {
    const placed = (id: string, order: number | null, list = "personal") => task(id, { notes: `LifeOS list: ${list}${order === null ? "" : `\nLifeOS order: ${order}`}\nNotes for ${id}` });
    const orders = (target: ReturnType<typeof task>[], movedId: string) =>
      todoMoveChanges(target, target.find(item => item.id === movedId)!, "personal").map(({ id, notes, parts }) => [id, Number(/order: (.*)/.exec(notes)![1]), parts.join()]);
    const [a, b, c] = [placed("a", 1000), placed("b", 2000), placed("c", 3000)];

    it("changes only the moved task when the list already has places", () => {
      expect(orders([c, a, b], "c")).toEqual([["c", 0, "order"]]);
      expect(orders([a, c, b], "c")).toEqual([["c", 1500, "order"]]);
      expect(orders([b, c, a], "a")).toEqual([["a", 4000, "order"]]);
      expect(orders([a, b, c], "b")).toEqual([]);
      const other = placed("x", 2500, "personal:Calls");
      expect(orders([a, b, other, c], "x")).toEqual([["x", 2500, "list,order"]]);
      expect(orders([a, other, b, c], "x")).toEqual([["x", 1500, "list,order"]]);
    });

    it("gives places to tasks that never had one, and renumbers when no gap is left", () => {
      const [d, e] = [placed("d", null), placed("e", null)];
      expect(orders([e, d], "e")).toEqual([["e", 1000, "order"], ["d", 2000, "order"]]);
      expect(orders([a, b, e, d], "e")).toEqual([["e", 3000, "order"], ["d", 4000, "order"]]);
      expect(orders([a, d, b], "d")).toEqual([["d", 1500, "order"]]);
      const tie = placed("tie", 1000);
      expect(orders([a, c, tie], "c")).toEqual([["c", 2000, "order"], ["tie", 3000, "order"]]);
    });

    it("keeps two drags made on devices that had not seen each other's", () => {
      const first = todoMoveChanges([c, a, b], c, "personal");
      const second = todoMoveChanges([b, c, a], a, "personal");
      for (const changes of [[...first, ...second], [...second, ...first]]) {
        const tasks = [a, b, c].map(item => changes.filter(({ id }) => id === item.id)
          .reduce((current, { notes, parts }) => ({ ...current, notes: mergeTodoNotes(current.notes, notes, parts) }), item));
        expect(buildTodoTaskModel(tasks).personal.map(item => item.id)).toEqual(["c", "b", "a"]);
      }
    });
  });

  it("builds one deterministic model for personal, class, and completed tasks", () => {
    const model = buildTodoTaskModel([
      task("later", { priority: "low" }),
      task("first", { notes: "LifeOS list: personal\nLifeOS order: 1000" }),
      task("physics", { notes: "LifeOS list: academic:phys-2325" }),
      task("done", { completed: true, completedAt: "2026-10-03T12:00:00.000Z" }),
      task("unknown", { notes: "LifeOS list: future-list" }),
    ]);

    expect(model.personal.map(item => item.id)).toEqual(["first", "later"]);
    expect(model.academic.get("phys-2325")?.map(item => item.id)).toEqual(["physics"]);
    expect(model.completed.map(item => item.id)).toEqual(["done"]);
    expect(model.openCount).toBe(3);
    expect(model.personalOpenCount).toBe(2);
    expect(model.academicOpenCount).toBe(1);
  });

  it("keeps the first list/order marker, invalid-key fallback, and completed sorting semantics", () => {
    const tasks = [
      task("bad-order", { notes: "LifeOS order: invalid\nLifeOS order: -10\nLifeOS list: personal", due: "2026-10-05T00:00:00Z", priority: "high" }),
      task("order-2", { notes: "Reminder\nLifeOS order: 2\nLifeOS list: personal\nLifeOS order: -99", due: "invalid" }),
      task("order-zero", { notes: "LifeOS order: \nLifeOS list: personal" }),
      task("order-neg", { notes: "LifeOS list: personal\nLifeOS order: -1" }),
      task("order-2-due", { notes: "LifeOS order: 2", due: "2026-09-30T00:00:00Z" }),
      task("no-order-due", { due: "2026-09-29T00:00:00Z" }),
      task("no-order-invalid-due", { due: "not-a-date", priority: "high" }),
      task("no-order-priority", { priority: "low" }),
      task("named", { notes: "LifeOS list: personal:Research\nLifeOS order: 5" }),
      task("class", { notes: "LifeOS list: academic:phys2325\nLifeOS order: 100" }),
      task("first-unknown", { notes: "LifeOS list: future:unknown\nLifeOS list: personal\nLifeOS order: -999" }),
      task("first-empty", { notes: "LifeOS list: \nLifeOS list: personal" }),
      task("completed-old", { completed: true, completedAt: "2026-10-02T00:00:00Z", notes: "LifeOS list: personal\nLifeOS order: -900" }),
      task("completed-new", { completed: true, completedAt: "2026-10-04T00:00:00Z", notes: "LifeOS list: academic:phys2325" }),
      task("completed-updated", { completed: true, updatedAt: "2026-10-03T00:00:00Z" }),
    ];
    const model = buildTodoTaskModel(tasks);
    expect(model.personal.map(item => item.id)).toEqual([
      "order-neg", "order-zero", "order-2-due", "order-2",
      "no-order-due", "bad-order", "no-order-invalid-due", "no-order-priority",
    ]);
    expect(model.personalLists.get("Research")?.map(item => item.id)).toEqual(["named"]);
    expect(model.academic.get("phys2325")?.map(item => item.id)).toEqual(["class"]);
    expect(model.completed.map(item => item.id)).toEqual(["completed-new", "completed-updated", "completed-old"]);
    expect(model).toMatchObject({ openCount: 10, personalOpenCount: 9, academicOpenCount: 1 });
    expect(model.personal[0]).toBe(tasks[3]);

    const tieA = task("same-id", { title: "first", notes: "LifeOS order: 1" });
    const tieB = { ...tieA, title: "second" };
    const tied = buildTodoTaskModel([tieB, tieA]);
    expect(tied.personal[0]).toBe(tieB);
    expect(tied.personal[1]).toBe(tieA);
  });

  it("matches the previous comparator across mixed lists, timestamps and stable ties", () => {
    // Independent reference for the previous model's sort contract.
    const order = (item: Task) => {
      const line = item.notes?.split("\n").find(value => value.startsWith("LifeOS order: "));
      if (!line) return null;
      const value = Number(line.slice("LifeOS order: ".length).trim());
      return Number.isFinite(value) ? value : null;
    };
    const due = (item: Task) => {
      const parsed = item.due ? Date.parse(item.due) : NaN;
      return Number.isFinite(parsed) ? parsed : null;
    };
    const weights = { high: 0, normal: 1, low: 2 };
    const compare = (left: Task, right: Task) => {
      const leftOrder = order(left);
      const rightOrder = order(right);
      if (leftOrder !== null || rightOrder !== null) {
        if (leftOrder === null) return 1;
        if (rightOrder === null) return -1;
        if (leftOrder !== rightOrder) return leftOrder - rightOrder;
      }
      const leftDue = due(left);
      const rightDue = due(right);
      if (leftDue !== null || rightDue !== null) {
        if (leftDue === null) return 1;
        if (rightDue === null) return -1;
        if (leftDue !== rightDue) return leftDue - rightDue;
      }
      return weights[left.priority] - weights[right.priority]
        || left.createdAt.localeCompare(right.createdAt)
        || left.id.localeCompare(right.id);
    };
    const markers = [
      "", "LifeOS list: personal", "LifeOS list: personal:Research",
      "LifeOS list: academic:phys2325", "LifeOS list: academic:engr2300",
      "LifeOS list: future:unknown", "LifeOS list: personal:",
      "LifeOS list: future:unknown\nLifeOS list: personal",
    ];
    const tasks = Array.from({ length: 384 }, (_, index) => {
      const orderLine = index % 7 === 0 ? "LifeOS order: " + (index % 12)
        : index % 9 === 0 ? "LifeOS order: invalid\nLifeOS order: -999"
          : index % 11 === 0 ? "LifeOS order: " : "";
      return task("task-" + index, {
        createdAt: "2026-10-" + String(index % 3 + 1).padStart(2, "0") + "T12:00:00Z",
        updatedAt: "2026-10-" + String(index % 6 + 1).padStart(2, "0") + "T12:00:00Z",
        completedAt: index % 13 === 0 ? "2026-10-" + String(index % 5 + 1).padStart(2, "0") + "T12:00:00Z" : undefined,
        completed: index % 13 === 0,
        due: index % 4 === 0 ? undefined : index % 6 === 0 ? "bad-date" : "2026-10-" + String(index % 6 + 1).padStart(2, "0") + "T12:00:00Z",
        priority: (["high", "normal", "low"] as const)[index % 3],
        notes: [markers[index % markers.length], orderLine, "Human note"].filter(Boolean).join("\n"),
      });
    });
    const originalOrder = [...tasks];
    const model = buildTodoTaskModel(tasks);
    const buckets = new Map<string, Task[]>();
    const completed: Task[] = [];
    for (const item of tasks) {
      const list = todoTaskList(item);
      if (!list) continue;
      if (item.completed) completed.push(item);
      else buckets.set(list, [...(buckets.get(list) ?? []), item]);
    }
    for (const items of buckets.values()) items.sort(compare);
    completed.sort((left, right) =>
      (right.completedAt ?? right.updatedAt).localeCompare(left.completedAt ?? left.updatedAt));

    expect(model.personal).toEqual(buckets.get("personal") ?? []);
    for (const [key, items] of model.personalLists) expect(items).toEqual(buckets.get("personal:" + key));
    for (const [key, items] of model.academic) expect(items).toEqual(buckets.get("academic:" + key));
    expect(model.completed).toEqual(completed);
    expect(model.openCount).toBe([...buckets.values()].reduce((sum, items) => sum + items.length, 0));
    expect(model.personalOpenCount).toBe([...buckets].filter(([key]) => key === "personal" || key.startsWith("personal:")).reduce((sum, [, items]) => sum + items.length, 0));
    expect(model.academicOpenCount).toBe([...buckets].filter(([key]) => key.startsWith("academic:")).reduce((sum, [, items]) => sum + items.length, 0));
    expect(tasks).toEqual(originalOrder);
    expect(model.personal.every(item => tasks.includes(item))).toBe(true);
  });

  it("parses each eligible open task's due date once, regardless of sort comparisons", () => {
    const tasks = Array.from({ length: 80 }, (_, index) => task("task-" + index, {
      notes: index % 5 === 0 ? "LifeOS list: future:unknown" : index % 7 === 0 ? "LifeOS list: academic:phys2325" : "LifeOS list: personal",
      completed: index % 9 === 0,
      due: index % 4 === 0 ? undefined : index % 6 === 0 ? "not-a-date" : "2026-10-01T12:00:00Z",
    }));
    const expected = tasks.filter(item => !item.completed && todoTaskList(item) !== null && item.due).length;
    const parse = vi.spyOn(Date, "parse");
    try {
      buildTodoTaskModel(tasks);
      expect(parse).toHaveBeenCalledTimes(expected);
    } finally {
      parse.mockRestore();
    }
  });

  it("classifies due dates relative to the caller-provided day", () => {
    const now = new Date(2026, 9, 4, 12, 0, 0).getTime();
    expect(todoDueState(task("none"), now)).toBe("none");
    expect(todoDueState(task("late", { due: new Date(2026, 9, 3, 23, 0, 0).toISOString() }), now)).toBe("overdue");
    expect(todoDueState(task("today", { due: new Date(2026, 9, 4, 18, 0, 0).toISOString() }), now)).toBe("today");
    expect(todoDueState(task("next", { due: new Date(2026, 9, 5, 9, 0, 0).toISOString() }), now)).toBe("upcoming");
  });

  it("summarizes open, overdue and due-today tasks without completed or unknown-list tasks", () => {
    const now = new Date(2026, 9, 4, 12, 0, 0).getTime();
    const tasks = [
      task("plain"),
      task("late", { due: new Date(2026, 9, 3, 23, 0, 0).toISOString() }),
      task("today", { due: new Date(2026, 9, 4, 18, 0, 0).toISOString(), notes: todoListMarker("academic:course") }),
      task("next", { due: new Date(2026, 9, 5, 9, 0, 0).toISOString() }),
      task("done-late", { due: new Date(2026, 9, 1, 9, 0, 0).toISOString(), completed: true }),
      task("unknown", { due: new Date(2026, 9, 1, 9, 0, 0).toISOString(), notes: "LifeOS list: future:thing" }),
    ];
    expect(todoOpenSummary(tasks, now)).toEqual({ open: 4, overdue: 1, today: 1 });
    expect(todoOpenSummary([], now)).toEqual({ open: 0, overdue: 0, today: 0 });
  });

  describe("class card pacing", () => {
    // Sunday, Oct 4 2026 at noon.
    const now = new Date(2026, 9, 4, 12, 0, 0).getTime();
    const at = (day: number, hour = 23) => new Date(2026, 9, day, hour, 59, 0).toISOString();

    it("counts work due through the next six days and names the next deadline", () => {
      const pacing = todoListPacing([
        task("thu", { due: at(8) }),
        task("tue", { due: at(6) }),
        task("later", { due: at(11) }),
        task("undated"),
        task("done", { due: at(5), completed: true }),
      ], now);
      expect(pacing).toEqual({ overdue: 0, dueThisWeek: 2, nextDue: Date.parse(at(6)), estimatedMinutes: 0 });
      expect(todoListPacingLabel(pacing!, now)).toBe(`2 due this week · next ${new Date(2026, 9, 6).toLocaleDateString(undefined, { weekday: "short" })}`);
    });

    it("leads with overdue work and adds estimates only when they exist", () => {
      const pacing = todoListPacing([
        task("late", { due: at(2), estimatedMinutes: 45 }),
        task("today", { due: at(4, 18), estimatedMinutes: 75 }),
        task("tomorrow", { due: at(5) }),
      ], now);
      expect(todoListPacingLabel(pacing!, now)).toBe("1 overdue · 2 due this week · ~2h left");
      expect(todoListPacingLabel(todoListPacing([task("t", { due: at(4, 18), estimatedMinutes: 30 })], now)!, now)).toBe("1 due this week · next today · ~30m left");
      expect(todoListPacingLabel(todoListPacing([task("t", { due: at(5), estimatedMinutes: 90 })], now)!, now)).toBe("1 due this week · next tomorrow · ~1.5h left");
    });

    it("shows nothing for lists with no dated work in the window", () => {
      expect(todoListPacing([task("undated"), task("far", { due: at(20) }), task("done", { due: at(3), completed: true })], now)).toBeNull();
      expect(todoListPacing([], now)).toBeNull();
    });
  });
});
