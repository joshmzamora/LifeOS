// @vitest-environment jsdom
import type { Task } from "@lifeos/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSimpleTodoTaskCreation } from "./use-simple-todo-task-creation";

const NO_TASKS: Task[] = [];
const mutate = vi.fn<Parameters<typeof useSimpleTodoTaskCreation>[1]>();
function Probe() {
  useSimpleTodoTaskCreation(NO_TASKS, mutate);
  return null;
}
async function openTaskLists() {
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Probe />));
  await act(async () => root.unmount());
}
function saveOldList(personal: { id: string; text: string; done: boolean }[]) {
  localStorage.setItem("lifeos.personal-profile.v1", "josh");
  localStorage.setItem("lifeos.simple-todo.v1", JSON.stringify({ academic: {}, personal }));
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  mutate.mockReset();
  mutate.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllGlobals());

it("does not bring a deleted old task back each time the task lists open", async () => {
  saveOldList([{ id: "old", text: "Buy a lamp", done: false }]);
  await openTaskLists();
  expect(mutate).toHaveBeenCalledExactlyOnceWith("import", "legacy:old", expect.objectContaining({ title: "Buy a lamp" }));
  // The task was deleted since, so it is missing from the synced list.
  await openTaskLists();
  expect(mutate).toHaveBeenCalledOnce();
});

it("moves the rest of an old list when one item cannot be saved, and retries that item", async () => {
  saveOldList([{ id: "long", text: "x".repeat(501), done: false }, { id: "next", text: "Call home", done: false }]);
  mutate.mockImplementation(async (_kind, id) => { if (id === "legacy:long") throw new Error("Enter a task title under 500 characters."); });
  await openTaskLists();
  expect(mutate.mock.calls.map(call => call[1])).toEqual(["legacy:long", "legacy:next"]);
  await openTaskLists();
  expect(mutate.mock.calls.map(call => call[1])).toEqual(["legacy:long", "legacy:next", "legacy:long"]);
});
