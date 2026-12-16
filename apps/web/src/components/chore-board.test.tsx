// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "@lifeos/core";
import type { NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import { buildChoreNotes } from "@/lib/todos/chore-model";
import { ChoreBoard } from "./chore-board";

const { changeView } = vi.hoisted(() => ({ changeView: vi.fn() }));
vi.mock("@/lib/todos/use-chore-view", () => ({
  useChoreView: () => ({ activeProfileId: "josh", view: "mine", changeView }),
}));

let host: HTMLDivElement;
let root: Root;
let createChore: ReturnType<typeof vi.fn<(input: NewTaskInput, completed?: boolean, silent?: boolean) => Promise<void>>>;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  changeView.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  createChore = vi.fn<(input: NewTaskInput, completed?: boolean, silent?: boolean) => Promise<void>>(async () => undefined);
  await act(async () => root.render(createElement(ChoreBoard, {
    tasks: [],
    onCreateTask: createChore,
    onToggleTask: async () => undefined,
    onUpdateTask: async () => undefined,
    onEditTask: () => undefined,
    onDeleteTask: async () => undefined,
  })));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function change(el: HTMLInputElement | HTMLSelectElement, value: string) {
  await act(async () => {
    const prototype = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLSelectElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLInputElement ? "input" : "change", { bubbles: true }));
  });
}

async function add() {
  const button = Array.from(host.querySelectorAll("button")).find(item => item.textContent?.trim() === "Add")!;
  await act(async () => button.click());
}

describe("Chore creation visibility", () => {
  it("switches from Mine to Everyone after creating an unassigned shared chore", async () => {
    await change(host.querySelector<HTMLInputElement>('input[aria-label="Chore name"]')!, "Clean kitchen");
    await add();
    expect(createChore).toHaveBeenCalledOnce();
    expect(changeView).toHaveBeenCalledWith("all");
    expect(host.querySelector<HTMLInputElement>('input[aria-label="Chore name"]')?.value).toBe("");
  });

  it("keeps Mine selected if the new chore belongs to the active profile", async () => {
    await change(host.querySelector('select[aria-label="Assignee"]') as unknown as HTMLSelectElement, "josh");
    await change(host.querySelector<HTMLInputElement>('input[aria-label="Chore name"]')!, "Wash dishes");
    await add();
    expect(createChore).toHaveBeenCalledOnce();
    expect(changeView).not.toHaveBeenCalled();
  });
});

describe("Completing a repeating chore again after an undo", () => {
  const notes = buildChoreNotes({ scope: "shared", frequency: "weekly", assignee: "josh" });
  const chore = (id: string, due: Date, title = "Wash dishes") =>
    ({ id, title, notes, due: due.toISOString(), completed: false, priority: "normal" }) as unknown as Task;
  const at = (days: number) => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    date.setHours(20, 0, 0, 0);
    return date;
  };
  async function complete(tasks: Task[]) {
    const onToggleTask = vi.fn(async () => undefined);
    await act(async () => root.render(createElement(ChoreBoard, {
      tasks, onCreateTask: createChore, onToggleTask,
      onUpdateTask: async () => undefined, onEditTask: () => undefined, onDeleteTask: async () => undefined,
    })));
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Complete Wash dishes"]')!.click());
    expect(onToggleTask).toHaveBeenCalledOnce();
  }

  it("does not schedule the next occurrence twice", async () => {
    await complete([chore("restored", at(3)), chore("next", at(10))]);
    expect(createChore).not.toHaveBeenCalled();
  });

  it("still schedules the next one beside a similar chore on another day", async () => {
    await complete([chore("monday", at(3)), chore("thursday", at(6)), chore("other", at(10), "Sweep")]);
    expect(createChore).toHaveBeenCalledOnce();
    expect(createChore.mock.calls[0][0].due).toBe(at(10).toISOString());
  });
});
