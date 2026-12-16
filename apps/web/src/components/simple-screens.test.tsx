// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Task } from "@lifeos/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { projectSuite, type SuiteOperation, type SuiteSnapshot } from "@/lib/storage/shared-suite";
import { generateInstances, mondayKeyOf, monthKeyOf } from "@/lib/suite/suite-model";
import { buildChoreNotes } from "@/lib/todos/chore-model";

const NOW = new Date("2026-12-16T18:00:00Z");
const suite = vi.hoisted(() => ({ value: {} as Record<string, unknown>, operations: [] as unknown[] }));
vi.mock("@/lib/hooks/use-shared-suite", () => ({ useSuite: () => suite.value }));
const gym = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("@/lib/gym/gym-open-request", () => ({ requestGymOpen: gym.open }));

import { defaultGymStateForProfile, EXERCISE_LIBRARY } from "@/lib/gym/gym-model";
import { SimpleChores } from "./simple-chores";
import { SimpleGym } from "./simple-gym";

let host: HTMLDivElement;
let root: Root;
let snapshot: SuiteSnapshot;
const remove = vi.fn(async () => undefined);
const togglePrivate = vi.fn(async () => undefined);
let privateTasks: Task[] = [];

/** The real projection, so a tap here does what it does on the server. */
function apply(draft: Record<string, unknown>) {
  const op = { id: `op-${suite.operations.length}`, at: NOW.getTime(), ...draft } as SuiteOperation;
  suite.operations.push(op);
  snapshot = { ...snapshot, ...projectSuite(snapshot, op, NOW.toISOString()) };
}
const draw = () => act(async () => {
  suite.value = {
    snapshot, ready: true, now: NOW, status: "All changes saved", mutate: apply,
    completeInstance: (instanceId: string, actor: string) => apply({ kind: "complete-instance", instanceId, actor }),
    uncompleteInstance: (instanceId: string, actor: string) => apply({ kind: "uncomplete-instance", instanceId, actor }),
    reassignInstance: (instanceId: string, assignee: string) => apply({ kind: "reassign-instance", instanceId, assignee }),
  };
  root.render(<SimpleChores privateTasks={[...privateTasks]} onTogglePrivate={togglePrivate} onDeletePrivate={remove} />);
});
const section = (name: string) => host.querySelector<HTMLElement>(`[aria-label="${name}"]`)!;
const row = (title: string) => [...host.querySelectorAll<HTMLButtonElement>(".simple-check")].find((item) => item.textContent?.startsWith(title))!;
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.textContent?.trim() === text)!;
const tap = async (element: HTMLElement) => { await act(async () => element.click()); await draw(); };
const rightClick = (element: HTMLElement) => act(async () => { element.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.open = false; });
  localStorage.setItem("lifeos.personal-profile.v1", "joel");
  suite.operations = [];
  privateTasks = [];
  snapshot = { revision: 1, epochMonday: "2026-12-07", xpEvents: [], instances: generateInstances([mondayKeyOf(NOW)], [monthKeyOf(NOW)]) };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await draw();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  localStorage.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("simple Chores", () => {
  it("shows Joel his four chores and one line per roommate, with no XP and no Tide", () => {
    expect(section("Your chores").querySelectorAll(".simple-row")).toHaveLength(4);
    expect(section("Your chores").querySelector("header span")?.textContent).toBe("4 left");
    expect([...section("Roommates").querySelectorAll("summary strong")].map((item) => item.textContent)).toEqual(["Josh", "Arav"]);
    expect(host.textContent).not.toMatch(/\bXP\b|\bTide\b|orca|quest|\bfish\b/i);
  });

  it("checks a chore with one tap on the row and takes it back with another", async () => {
    const title = section("Your chores").querySelector("strong")!.textContent!;
    await tap(row(title));
    expect(row(title).getAttribute("aria-pressed")).toBe("true");
    expect(section("Your chores").querySelector("header span")?.textContent).toBe("3 left");
    await tap(row(title));
    expect(row(title).getAttribute("aria-pressed")).toBe("false");
  });

  it("adds a chore to the suite's shared list and gives it to a roommate", async () => {
    await act(async () => button("Add a chore").click());
    const name = host.querySelector<HTMLInputElement>('[aria-label="Chore name"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "  Buy   sponges ");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Arav").click());
    await act(async () => button("Weekly").click());
    await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    await draw();
    expect(snapshot.chores).toMatchObject([{ title: "Buy sponges", assignee: "arav", repeat: "weekly", completedBy: null }]);
    expect(section("Arav's chores").textContent).toContain("Buy sponges");
  });

  it("swaps a chore from the hold menu", async () => {
    const title = section("Your chores").querySelector("strong")!.textContent!;
    await rightClick(row(title));
    expect(host.querySelector("dialog")?.getAttribute("aria-label")).toBe(title);
    await tap(button("Give to Josh"));
    expect(section("Josh's chores").textContent).toContain(title);
    expect(section("Your chores").textContent).not.toContain(title);
  });

  it("opens the menu after a still press, and the release doesn't also check the chore", async () => {
    vi.useFakeTimers();
    const title = section("Your chores").querySelector("strong")!.textContent!;
    const press = (type: string, x = 10) => act(async () => { row(title).dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 10, detail: 1 })); });
    // Scrolling away never opens it.
    await press("pointerdown");
    await press("pointermove", 40);
    await act(async () => { vi.advanceTimersByTime(600); });
    expect(host.querySelector("dialog")).toBeNull();
    await press("pointerdown");
    await act(async () => { vi.advanceTimersByTime(600); });
    expect(host.querySelector("dialog")).not.toBeNull();
    await press("pointerup");
    await press("click");
    expect(suite.operations).toEqual([]);
    vi.useRealTimers();
  });

  it("offers to share older chores that only this profile can see", async () => {
    privateTasks = [{
      id: "old", title: "Water plants", completed: false, priority: "normal", schedulingType: "flexible", createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
      notes: buildChoreNotes({ scope: "shared", frequency: "biweekly", assignee: "josh" }),
    }];
    await draw();
    expect(section("Chores only you can see").textContent).toContain("1 older chore is only on your side.");
    await tap(button("Share"));
    expect(snapshot.chores).toMatchObject([{ id: "task:old", title: "Water plants", assignee: "josh", repeat: "biweekly" }]);
    expect(remove).toHaveBeenCalledExactlyOnceWith("old");
  });
});

describe("simple Gym", () => {
  it("shows the next workout, what's in it and one Start button, with no XP and no Tide", async () => {
    const state = defaultGymStateForProfile("joel");
    await act(async () => root.render(<SimpleGym state={state} library={EXERCISE_LIBRARY} rotation={state.routines} nextRoutineId={state.routines[0].id} hours="Open until 11 PM" />));
    const card = section("Next workout");
    expect(card.querySelector("h2")?.textContent).toBe("Push");
    expect(card.querySelectorAll("li")).toHaveLength(state.routines[0].exerciseIds.length);
    expect(host.textContent).not.toMatch(/\bXP\b|\bTide\b|orca|quest|unlock|\bSpin\b/i);
    expect([...host.querySelectorAll("button")].filter((item) => item.textContent === "Start")).toHaveLength(1);

    // Tapping another workout only shows it; Start is a separate decision.
    await act(async () => row("Pull").click());
    expect(section("Next workout").querySelector("h2")?.textContent).toBe("Pull");
    expect(gym.open).not.toHaveBeenCalled();
    await act(async () => button("Start").click());
    expect(gym.open).toHaveBeenCalledExactlyOnceWith(state.routines[1].id);

    // Once a workout is logged, the next one is back on top.
    const finished = { id: "log", routineId: state.routines[1].id, name: "Pull", startedAt: "2026-12-16T17:00:00Z", endedAt: "2026-12-16T18:00:00Z", notes: "", restSeconds: 90, exercises: [] };
    await act(async () => root.render(<SimpleGym state={{ ...state, history: [finished] }} library={EXERCISE_LIBRARY} rotation={state.routines} nextRoutineId={state.routines[2].id} hours="Open until 11 PM" />));
    expect(section("Next workout").querySelector("h2")?.textContent).toBe("Legs/Abs");

    await rightClick(row("Push"));
    await act(async () => button("Edit workout").click());
    expect(gym.open).toHaveBeenLastCalledWith({ editRoutineId: state.routines[0].id });
  });
});
