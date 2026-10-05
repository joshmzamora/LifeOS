import { describe, expect, it } from "vitest";
import {
  createCustomTodoCourse,
  legacyTodoCandidates,
  readCustomTodoCourses,
  readLegacyTodoState,
  readTodoTab,
  writeCustomTodoCourses,
  writeTodoTab,
  readPersonalTodoLists,
  writePersonalTodoLists,
} from "./simple-todo-persistence";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();

  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

describe("simple todo persistence", () => {
  it("round-trips named personal lists and rejects corrupt saved metadata", () => {
    const storage = new MemoryStorage();
    writePersonalTodoLists(storage, ["  Work  ", "Work", "Shopping"]);
    expect(readPersonalTodoLists(storage)).toEqual(["Work", "Shopping"]);
    storage.setItem("lifeos.simple-todo.personal-lists.v1", '[null, 3, "", "Valid"]');
    expect(readPersonalTodoLists(storage)).toEqual(["Valid"]);
    storage.setItem("lifeos.simple-todo.personal-lists.v1", '{');
    expect(readPersonalTodoLists(storage)).toEqual([]);
  });

  it("normalizes removed legacy tabs to Tasks", () => {
    const storage = new MemoryStorage();

    for (const legacy of ["personal", "roommates", "chores", "academic"]) {
      storage.setItem("lifeos.simple-todo.active-tab.v1", legacy);
      expect(readTodoTab(storage)).toBe("tasks");
    }

    storage.setItem("lifeos.simple-todo.active-tab.v1", "completed");
    expect(readTodoTab(storage)).toBe("completed");
    storage.setItem("lifeos.simple-todo.active-tab.v1", "unknown");
    expect(readTodoTab(storage)).toBeNull();
  });

  it("round-trips the current tab", () => {
    const storage = new MemoryStorage();
    writeTodoTab(storage, "daily");
    expect(readTodoTab(storage)).toBe("daily");
  });

  it("sanitizes saved custom courses instead of trusting storage", () => {
    const storage = new MemoryStorage();
    storage.setItem("lifeos.simple-todo.custom-courses.v1", JSON.stringify([
      { id: "a", code: "  PHYS 2325  ", title: "  Mechanics  " },
      { id: "b", code: "ENGR 2300" },
      { id: 3, code: "bad" },
      null,
    ]));

    expect(readCustomTodoCourses(storage)).toEqual([
      { id: "a", code: "PHYS 2325", title: "Mechanics" },
      { id: "b", code: "ENGR 2300", title: "ENGR 2300" },
    ]);

    writeCustomTodoCourses(storage, [{ id: "c", code: "ECS 1210", title: "MATLAB" }]);
    expect(readCustomTodoCourses(storage)).toEqual([{ id: "c", code: "ECS 1210", title: "MATLAB" }]);
  });

  it("creates deterministic custom course ids when a clock is supplied", () => {
    expect(createCustomTodoCourse("  Linear Algebra  ", 36)).toEqual({
      id: "custom-linear-algebra-10",
      code: "Linear Algebra",
      title: "Linear Algebra",
    });
  });

  it("reads legacy todo state only for Josh and flattens migration candidates", () => {
    const storage = new MemoryStorage();
    storage.setItem("lifeos.personal-profile.v1", "josh");
    storage.setItem("lifeos.simple-todo.v1", JSON.stringify({
      personal: [{ id: "p", text: "Call home", done: false }],
      academic: { phys: [{ id: "a", text: "Lab", done: true }] },
    }));

    const state = readLegacyTodoState(storage);
    expect(state).not.toBeNull();
    expect(legacyTodoCandidates(state!)).toEqual([
      { item: { id: "p", text: "Call home", done: false }, list: "personal" },
      { item: { id: "a", text: "Lab", done: true }, list: "academic:phys" },
    ]);

    storage.setItem("lifeos.personal-profile.v1", "joel");
    expect(readLegacyTodoState(storage)).toBeNull();
  });
});
