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

describe("Private chores that are saving", () => {
  const chore = (title: string, scope: "personal" | "shared" = "personal") =>
    ({ id: title, title, notes: buildChoreNotes({ scope, frequency: "weekly", assignee: "josh" }), completed: false, priority: "normal" }) as unknown as Task;
  const draw = (tasks: Task[], onToggleTask: (task: Task, done: boolean) => Promise<void>) => act(async () => root.render(createElement(ChoreBoard, {
    tasks, onCreateTask: createChore, onToggleTask,
    onUpdateTask: async () => undefined, onEditTask: () => undefined, onDeleteTask: async () => undefined,
  })));
  const check = (title: string) => act(async () => host.querySelector<HTMLButtonElement>(`button[aria-label="Complete ${title}"]`)!.click());

  it("saves a second check made while the first is still saving, and one failing doesn't stop the next", async () => {
    let finish!: () => void;
    const toggle = vi.fn(async (task: Task, done: boolean) => {
      void done;
      if (task.id === "Alpha") await new Promise<void>((_, reject) => { finish = () => reject(new Error("Alpha failed")); });
    });
    await draw([chore("Alpha"), chore("Bravo")], toggle);
    await check("Alpha");
    await check("Bravo");
    expect(toggle.mock.calls.map(([task, done]) => [task.id, done])).toEqual([["Alpha", true]]);
    await act(async () => finish());
    expect(toggle.mock.calls.map(([task, done]) => [task.id, done])).toEqual([["Alpha", true], ["Bravo", true]]);
    expect(host.querySelector('[role="status"]')?.textContent).toBe("Alpha failed");
  });

  it("never says that roommates can see a chore that is only saved here", async () => {
    await draw([chore("Mop", "shared")], async () => undefined);
    expect(host.textContent).toContain("Only you can see these, even ones with a roommate’s name.");
    expect([...host.querySelectorAll("h3")].map((heading) => heading.textContent)).toEqual(["Personal", "To share later"]);
    expect([...host.querySelectorAll('select[aria-label="Chore type"] option')].map((option) => option.textContent)).toEqual(["Personal", "To share later"]);
    // Still saved as before, so Simple goes on offering to share it.
    await change(host.querySelector<HTMLInputElement>('input[aria-label="Chore name"]')!, "Dust");
    await add();
    expect(createChore.mock.calls[0][0].notes).toBe(buildChoreNotes({ scope: "shared", frequency: "weekly", assignee: "unassigned" }));
  });
});
