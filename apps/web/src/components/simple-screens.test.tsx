// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Task } from "@lifeos/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHARED_CHORE_LIMIT, projectSuite, type SharedChore, type SuiteOperation, type SuiteSnapshot } from "@/lib/storage/shared-suite";
import { generateInstances, mondayKeyOf, monthKeyOf } from "@/lib/suite/suite-model";
import type { NewTaskInput } from "@/lib/hooks/use-lifeos-store";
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
const togglePrivate = vi.fn(async (task: Task, done: boolean) => { void task; void done; });
const createPrivate = vi.fn(async (input: NewTaskInput) => { void input; });
const updatePrivate = vi.fn(async (id: string, input: NewTaskInput) => { void id; void input; });
let privateTasks: Task[] = [];
let confirmed: SharedChore[] | null = null;
let copyChore: ((draft: Record<string, unknown>) => Promise<void>) | null = null;

/** The real projection, so a tap here does what it does on the server. */
function apply(draft: Record<string, unknown>) {
  const op = { id: `op-${suite.operations.length}`, at: NOW.getTime(), ...draft } as SuiteOperation;
  suite.operations.push(op);
  snapshot = { ...snapshot, ...projectSuite(snapshot, op, NOW.toISOString()) };
}
const draw = (show?: "added" | "mine") => act(async () => {
  suite.value = {
    snapshot, ready: true, now: NOW, status: "All changes saved", mutate: apply, confirmedChores: confirmed, copyChore: copyChore ?? (async (draft: Record<string, unknown>) => apply(draft)),
    completeInstance: (instanceId: string, actor: string) => apply({ kind: "complete-instance", instanceId, actor }),
    uncompleteInstance: (instanceId: string, actor: string) => apply({ kind: "uncomplete-instance", instanceId, actor }),
    reassignInstance: (instanceId: string, assignee: string) => apply({ kind: "reassign-instance", instanceId, assignee }),
  };
  root.render(<SimpleChores show={show} privateTasks={[...privateTasks]} onTogglePrivate={togglePrivate} onDeletePrivate={remove} onCreatePrivate={createPrivate} onUpdatePrivate={updatePrivate} />);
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
  confirmed = null;
  copyChore = null;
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

  const typeName = (text: string) => act(async () => {
    const name = host.querySelector<HTMLInputElement>('[aria-label="Chore name"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, text);
    name.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const submit = () => act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  const shared = (id: string, more: Partial<SharedChore> = {}): SharedChore => ({ id, title: id, assignee: "joel", repeat: "weekly", completedBy: null, completedAt: null, ...more });

  it("saving an edit keeps what a roommate changed while the form was open", async () => {
    snapshot = { ...snapshot, chores: [shared("Dishes")] };
    await draw();
    await rightClick(row("Dishes"));
    await tap(button("Edit"));
    apply({ kind: "save-chore", choreId: "Dishes", title: "Dishes", assignee: "arav", repeat: "daily" });
    await draw();
    await typeName("Pans");
    await submit();
    expect(snapshot.chores).toMatchObject([{ title: "Pans", assignee: "arav", repeat: "daily" }]);
    // Giving away one that was removed meanwhile doesn't bring it back.
    apply({ kind: "save-chore", choreId: "Dishes", title: "Pans", assignee: "joel", repeat: "daily" });
    await draw();
    await rightClick(row("Pans"));
    apply({ kind: "delete-chore", choreId: "Dishes" });
    await tap(button("Give to Josh"));
    expect(snapshot.chores).toEqual([]);
  });

  it.each([undefined, "added", "mine"] as const)("says the list is full and keeps what was typed (%s)", async (show) => {
    snapshot = { ...snapshot, chores: Array.from({ length: SHARED_CHORE_LIMIT }, (_, index) => shared(`c${index}`)) };
    await draw(show);
    await act(async () => button("Add a chore").click());
    await typeName("Buy sponges");
    await submit();
    expect(host.querySelector('dialog [role="alert"]')?.textContent).toContain("The list is full.");
    expect(host.querySelector<HTMLInputElement>('[aria-label="Chore name"]')!.value).toBe("Buy sponges");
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

  it("shows a private chore on its day and keeps the next round out of the way", async () => {
    const own = (id: string, days: number, completed = false): Task => {
      const due = new Date(NOW);
      due.setDate(due.getDate() + days);
      return {
        id, title: id, due: due.toISOString(), completed, ...(completed ? { completedAt: NOW.toISOString() } : {}), priority: "normal", schedulingType: "flexible",
        createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", notes: buildChoreNotes({ scope: "personal", frequency: "weekly", assignee: "joel" }),
      };
    };
    privateTasks = [own("Laundry", 0), own("Water plants", 7), own("Change sheets", 0, true)];
    await draw();
    expect(section("Just you").querySelector("header span")?.textContent).toBe("1 left");
    expect([...section("Private chores for today").querySelectorAll("strong")].map((item) => item.textContent)).toEqual(["Laundry", "Change sheets"]);
    expect(section("Private chores for later").textContent).toContain("Water plants");

    // It is checked at once, however long saving takes.
    let saved = () => undefined as void;
    togglePrivate.mockImplementationOnce(() => new Promise((resolve) => { saved = () => resolve(undefined); }));
    await act(async () => row("Laundry").click());
    expect(row("Laundry").getAttribute("aria-pressed")).toBe("true");
    expect(section("Just you").querySelector("header span")?.textContent).toBe("All done");
    // Tapped again before that finished, it goes back and both are saved in order.
    await act(async () => row("Laundry").click());
    expect(row("Laundry").getAttribute("aria-pressed")).toBe("false");
    await act(async () => saved());
    expect(togglePrivate.mock.calls).toEqual([[privateTasks[0], true], [privateTasks[0], false]]);

    await rightClick(row("Laundry"));
    await tap(button("Do it tomorrow"));
    const [id, input] = updatePrivate.mock.calls[0];
    expect([id, new Date(input.due!).getDate()]).toEqual(["Laundry", new Date(NOW.getTime() + 86_400_000).getDate()]);
  });

  it("adds one just for you, starting today", async () => {
    await act(async () => button("Add a chore").click());
    const name = host.querySelector<HTMLInputElement>('[aria-label="Chore name"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Call home");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Just me").click());
    await act(async () => button("Weekly").click());
    await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(suite.operations).toEqual([]);
    const input = createPrivate.mock.calls[0][0];
    expect(input).toMatchObject({ title: "Call home", notes: buildChoreNotes({ scope: "personal", frequency: "weekly", assignee: "joel" }) });
    expect(new Date(input.due!).toDateString()).toBe(NOW.toDateString());
  });

  it("saves a second one while the first is still on its way, and gives a failed one back", async () => {
    const add = async (title: string) => {
      await act(async () => button("Add a chore").click());
      const name = host.querySelector<HTMLInputElement>('[aria-label="Chore name"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, title);
        name.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => button("Just me").click());
      await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    };
    let saved = () => undefined as void;
    createPrivate.mockImplementationOnce(() => new Promise((resolve) => { saved = () => resolve(undefined); }));
    await add("Laundry");
    await add("Vitamins");
    await act(async () => saved());
    expect(createPrivate.mock.calls.map(([input]) => input.title)).toEqual(["Laundry", "Vitamins"]);
    createPrivate.mockImplementationOnce(async () => { throw new Error("You’re offline."); });
    await add("Call home");
    expect(host.querySelector('[role="alert"]')!.textContent).toBe("You’re offline.");
    expect(host.querySelector<HTMLInputElement>('[aria-label="Chore name"]')!.value).toBe("Call home");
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

  describe("sharing that was still pending", () => {
    const original = (id: string, title = "Rug", more: Partial<Task> = {}): Task => ({
      id, title, completed: false, priority: "normal", schedulingType: "flexible", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z",
      due: NOW.toISOString(), notes: buildChoreNotes({ scope: "shared", frequency: "weekly", assignee: "joel" }), ...more,
    });
    const reachSuite = async (chore: SharedChore) => { snapshot = { ...snapshot, chores: [chore] }; confirmed = [chore]; await draw(); };

    it("finishes once the suite has the copy, and takes the message away", async () => {
      privateTasks = [original("a")];
      await draw();
      copyChore = async (draft) => { apply(draft); throw new Error("Sharing is pending."); };
      await draw();
      await tap(button("Share"));
      expect(host.querySelector('[role="alert"]')?.textContent).toContain("Sharing is pending.");
      expect(section("Chores only you can see").textContent).toContain("1 older chore is only on your side.");
      expect(remove).not.toHaveBeenCalled();
      // A roommate already changed it: that stays, and the original still goes.
      await reachSuite(shared("task:a", { title: "Rug", assignee: "arav", repeat: "monthly" }));
      expect(remove).toHaveBeenCalledExactlyOnceWith("a");
      expect(host.querySelector('[role="alert"]')).toBeNull();
      expect(section("Chores only you can see")).toBeNull();
      expect(suite.operations).toHaveLength(1);
    });

    it("keeps an original that was renamed, or whose name another chore only shares", async () => {
      privateTasks = [original("a", "Big rug"), original("b")];
      await reachSuite(shared("task:a", { title: "Rug" }));
      expect(remove).not.toHaveBeenCalled();
      expect(section("Chores only you can see").textContent).toContain("2 older chores are");
    });

    it("counts a check made on the original, and drops its next round instead of sharing a second copy", async () => {
      privateTasks = [original("a", "Rug", { completed: true, completedAt: NOW.toISOString() }), original("a:round:2")];
      await reachSuite(shared("task:a", { title: "Rug" }));
      expect(snapshot.chores).toMatchObject([{ id: "task:a", completedBy: "joel" }]);
      expect(remove).toHaveBeenCalledExactlyOnceWith("a:round:2");
    });
  });
});

describe("simple Gym", () => {
  it("shows the next workout, what's in it and one Start button, with no XP and no Tide", async () => {
    const state = defaultGymStateForProfile("joel");
    await act(async () => root.render(<SimpleGym state={state} library={EXERCISE_LIBRARY} rotation={state.routines} nextRoutineId={state.routines[0].id} hours="Open until 11 PM" />));
    const card = section("Next workout");
    expect(card.querySelector("h2")?.textContent).toBe("Push");
    expect(section("Exercise preview").querySelectorAll("li")).toHaveLength(state.routines[0].exerciseIds.length);
    expect(host.textContent).not.toMatch(/\bXP\b|\bTide\b|orca|quest|unlock|\bSpin\b/i);
    expect([...host.querySelectorAll("button")].filter((item) => item.textContent === "Start workout")).toHaveLength(1);

    // Tapping another workout only shows it; Start is a separate decision.
    await act(async () => row("Pull").click());
    expect(section("Next workout").querySelector("h2")?.textContent).toBe("Pull");
    expect(gym.open).not.toHaveBeenCalled();
    await act(async () => button("Start workout").click());
    expect(gym.open).toHaveBeenCalledExactlyOnceWith(state.routines[1].id);

    // Once a workout is logged, the next one is back on top.
    const finished = { id: "log", routineId: state.routines[1].id, name: "Pull", startedAt: "2026-12-16T17:00:00Z", endedAt: "2026-12-16T18:00:00Z", notes: "", restSeconds: 90, exercises: [] };
    await act(async () => root.render(<SimpleGym state={{ ...state, history: [finished] }} library={EXERCISE_LIBRARY} rotation={state.routines} nextRoutineId={state.routines[2].id} hours="Open until 11 PM" />));
    expect(section("Next workout").querySelector("h2")?.textContent).toBe("Legs/Abs");

    await rightClick(row("Push"));
    await act(async () => button("Edit workout").click());
    expect(gym.open).toHaveBeenLastCalledWith({ editRoutineId: state.routines[0].id });
  });

  it("lists unfinished workouts with their sets and resumes one, but not over the current workout", async () => {
    const draft = { id: "draft", name: "Push (device recovery)", startedAt: "2026-12-16T17:00:00Z", notes: "", restSeconds: 90,
      exercises: [{ id: "e", exerciseId: "bench-press", name: "Bench", notes: "", sets: [true, true, false].map((completed, index) => ({ id: `s${index}`, weight: 100, reps: 5, rpe: null, completed })) }] };
    const state = { ...defaultGymStateForProfile("joel"), recoveredActiveWorkouts: [draft] };
    const show = (value: typeof state & { activeWorkout: typeof draft | null }) => act(async () =>
      root.render(<SimpleGym state={value} library={EXERCISE_LIBRARY} rotation={state.routines} nextRoutineId={state.routines[0].id} hours="Open until 11 PM" />));
    await show({ ...state, activeWorkout: null });
    expect(section("Unfinished workouts").textContent).toContain("2 sets logged");
    await act(async () => row("Push (device recovery)").click());
    expect(gym.open).toHaveBeenLastCalledWith({ draftId: "draft" });
    await show({ ...state, activeWorkout: { ...draft, id: "now", name: "Pull" } });
    expect(row("Push (device recovery)").disabled).toBe(true);
    expect(section("Unfinished workouts").textContent).toContain("Finish the current workout first");
  });

  it("leads to a merge that is waiting, also without an open workout", async () => {
    const state = defaultGymStateForProfile("joel");
    await act(async () => root.render(<SimpleGym state={state} library={EXERCISE_LIBRARY} rotation={state.routines} hours="Open until 11 PM" conflict />));
    await act(async () => section("Workouts to merge").querySelector("button")!.click());
    expect(gym.open).toHaveBeenLastCalledWith({ view: "history" });
  });
});

it("shows only logged training days and plots working weights in session order", async () => {
  const state = defaultGymStateForProfile("josh");
  const routine = state.routines[0];
  const today = new Date().toISOString();
  state.history = [115, 100].map(weight => ({
    id: String(weight), name: "Upper", notes: "", startedAt: today, endedAt: today, restSeconds: 90,
    exercises: [{ id: "lift", name: "Bench", notes: "", exerciseId: routine.exerciseIds[0],
      sets: [{ id: "working", weight, reps: 8, rpe: null, completed: true },
        { id: "skip", weight: 180, reps: 8, rpe: null, completed: false },
        { id: "warm", weight: 135, reps: 8, type: "warmup", rpe: null, completed: true }] }],
  }));
  await act(async () => root.render(<SimpleGym state={state} library={EXERCISE_LIBRARY} rotation={state.routines} hours="Open" />));
  expect(host.querySelectorAll(".gym-week [data-trained]")).toHaveLength(1);
  await act(async () => host.querySelector<HTMLButtonElement>(".lift-list button")!.click());
  expect([...host.querySelectorAll(".lift-trend span")].map(node => node.textContent)).toEqual(["100", "115"]);
  await act(async () => host.querySelector<HTMLButtonElement>(".gym-week")!.click());
  expect(gym.open).toHaveBeenCalledWith({ view: "history" });
});
