import { expect, it } from "vitest";
import { mergeState } from "./merge-state";

const base = { theme: "light", tabs: ["a", "b"], items: [{ id: "1", n: 1 }, { id: "2", n: 1 }], logs: { mon: 1 } };

it("combines edits to different fields, items and entries", () => {
  const local = { ...base, theme: "dark", items: [{ id: "1", n: 2 }, { id: "2", n: 1 }, { id: "3", n: 1 }], logs: { mon: 1, tue: 1 } };
  const remote = { ...base, tabs: ["a", "b", "c"], items: [{ id: "1", n: 1 }, { id: "2", n: 5 }, { id: "4", n: 1 }], logs: { mon: 1, wed: 1 } };
  expect(mergeState(base, local, remote)).toEqual({
    theme: "dark", tabs: ["a", "b", "c"],
    items: [{ id: "1", n: 2 }, { id: "2", n: 5 }, { id: "3", n: 1 }, { id: "4", n: 1 }],
    logs: { mon: 1, tue: 1, wed: 1 },
  });
});

it("keeps deletions from either side, unless the other side edited the item", () => {
  expect(mergeState(base, { ...base, items: [base.items[1]], logs: {} }, { ...base, tabs: ["b"] }))
    .toEqual({ theme: "light", tabs: ["b"], items: [{ id: "2", n: 1 }], logs: {} });
  expect(mergeState(base, { ...base, items: [base.items[1]] }, { ...base, items: [{ id: "1", n: 9 }, base.items[1]] }))
    .toMatchObject({ items: [{ id: "2", n: 1 }, { id: "1", n: 9 }] });
});

it("merges lists of plain values by what each side added and removed", () => {
  expect(mergeState(["a", "b", "c"], ["c", "a", "x"], ["a", "b", "y"])).toEqual(["a", "x", "y"]);
  // Each side kept something, so an empty list is nobody's choice.
  expect(mergeState(["home", "gym"], ["home"], ["gym"])).toEqual(["home"]);
  // Clearing it, though, is a choice.
  expect(mergeState(["todo", "gym"], ["todo"], [])).toEqual([]);
  expect(mergeState(["todo", "gym"], [], ["todo"])).toEqual([]);
});

it("keeps this device's value when both changed the same one", () => {
  expect(mergeState({ theme: "light" }, { theme: "dark" }, { theme: "sunset" })).toEqual({ theme: "dark" });
});
