// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NewTaskInput } from "@/lib/hooks/use-lifeos-store";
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
