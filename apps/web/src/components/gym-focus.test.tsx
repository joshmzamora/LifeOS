// @vitest-environment jsdom
import { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Stop } from "@/lib/gym/gym-coach";
import { defaultGymStateForProfile, type ActiveGymWorkout, type GymSet } from "@/lib/gym/gym-model";
import { GymFocus } from "./gym-focus";

let host: HTMLDivElement;
let root: Root;
const latest: { workout?: ActiveGymWorkout } = {};
const onFinish = vi.fn();

const set = (id: string, weight: number, completed = false): GymSet => ({ id, weight, reps: 8, rpe: null, completed, type: "working" });
const workout = (...exercises: GymSet[][]): ActiveGymWorkout => ({
  id: "w", name: "Upper", startedAt: new Date().toISOString(), notes: "", restSeconds: 0,
  exercises: exercises.map((sets, index) => ({ id: `e${index}`, exerciseId: `x${index}`, name: `Exercise ${index}`, notes: "", sets })),
});

function Harness({ first }: { first: ActiveGymWorkout }) {
  const [active, setActive] = useState(first);
  const [stop, setStop] = useState<Stop | null>(null);
  useEffect(() => { latest.workout = active; }, [active]);
  const change = (setId: string, patch: Partial<GymSet>, carry: string[] = []) => setActive((current) => ({ ...current, exercises: current.exercises.map((exercise) => ({ ...exercise, sets: exercise.sets.map((item) => item.id === setId || carry.includes(item.id) ? { ...item, ...patch } : item) })) }));
  return <GymFocus active={active} state={defaultGymStateForProfile("josh")} library={[]} clock={0} weightStep={5} record={null} warning={null}
    stop={stop} onStop={setStop} offer={null} onClose={vi.fn()} onFinish={onFinish}
    onAddSet={(id) => setActive((current) => ({ ...current, exercises: current.exercises.map((exercise) => exercise.id === id ? { ...exercise, sets: [...exercise.sets, set("new", 100)] } : exercise) }))}
    edits={{
      onUpdateSet: (_, id, patch, carry) => change(id, patch, carry), onRename: vi.fn(), onWorkoutNotes: vi.fn(), onAddExercise: vi.fn(), onSwapExercise: vi.fn(), onDiscard: vi.fn(), onMoveExercise: vi.fn(),
      onToggleSuperset: vi.fn(), onRemoveExercise: vi.fn(), onExerciseNotes: vi.fn(), onRemoveSet: vi.fn(), onOpenPlate: vi.fn(),
    }}
    onCompleteSet={(_, id) => { const now = active.exercises.flatMap(({ sets }) => sets).find((item) => item.id === id)!; change(id, { completed: !now.completed }); return !now.completed; }} />;
}

const show = (first: ActiveGymWorkout) => act(async () => root.render(<Harness first={first} />));
const button = (name: string | RegExp) => [...host.querySelectorAll("button")].find((node) => {
  const label = node.getAttribute("aria-label") ?? node.textContent ?? "";
  return typeof name === "string" ? label === name : name.test(label);
})!;
const log = () => host.querySelector<HTMLButtonElement>(".focus-log")!;
const tap = (node: HTMLElement) => act(async () => node.click());
const wait = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });
const point = (node: HTMLElement, type: string) => act(async () => { node.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0 })); });
const weights = () => latest.workout!.exercises.map(({ sets }) => sets.map(({ weight }) => weight));

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.open = false; });
  vi.useFakeTimers({ now: Date.parse("2026-12-14T18:00:00Z") });
  onFinish.mockClear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("logs once for a double tap, then moves on, and finishes at the end", async () => {
  await show(workout([set("a", 100), set("b", 100)]));
  await tap(log());
  await wait(100);
  await tap(log());
  expect(latest.workout!.exercises[0].sets.map(({ completed }) => completed)).toEqual([true, false]);
  await wait(500);
  expect(log().textContent).toBe("Log set 2");
  await tap(log());
  await wait(500);
  expect(log().textContent).toBe("Finish workout");
  await tap(log());
  expect(onFinish).toHaveBeenCalledOnce();
});

describe("a slow second tap", () => {
  it.each([405, 419, 450])("%i ms after logging changes nothing", async (gap) => {
    const logged = () => latest.workout!.exercises.map(({ sets }) => sets.map(({ completed }) => completed));
    for (const [first, after] of [
      [workout([set("a", 100)], [set("b", 45), set("c", 45)]), [[true], [false, false]]],
      [workout([set("a", 100), set("b", 100), set("c", 100)]), [[true, false, false]]],
      [workout([set("a", 100)]), [[true]]],
    ] as const) {
      await act(async () => root.unmount());
      root = createRoot(host);
      await show(first);
      await tap(log());
      await wait(gap);
      expect(log().textContent).toBe("Logged");
      await tap(log());
      expect(logged()).toEqual(after);
      expect(onFinish).not.toHaveBeenCalled();
      await wait(500 - gap);
      await tap(log());
      expect(onFinish.mock.calls.length + logged().flat().filter(Boolean).length).toBe(2);
      onFinish.mockClear();
    }
  });
});

it("a held button never changes the set that was just logged, or the next exercise", async () => {
  await show(workout([set("a", 100)], [set("b", 45)]));
  await tap(log());
  await point(button("More weight"), "pointerdown");
  await wait(2_000);
  expect(weights()).toEqual([[100], [45]]);
  expect(host.querySelector("h2")!.textContent).toBe("Exercise 1");
});

it("carries a new weight to the sets that had the same one, not to those it passes", async () => {
  await show(workout([set("a", 135), set("b", 135), set("c", 125), set("d", 115)]));
  for (let count = 0; count < 5; count++) { await point(button("Less weight"), "pointerdown"); await point(button("Less weight"), "pointerup"); }
  expect(weights()).toEqual([[110, 110, 125, 115]]);
});

it("goes to a set you add after the last one", async () => {
  await show(workout([set("a", 100, true)]));
  expect(log().textContent).toBe("Finish workout");
  await tap(button("Add a set"));
  expect(log().textContent).toBe("Log set 2");
  await tap(log());
  expect(latest.workout!.exercises[0].sets.every(({ completed }) => completed)).toBe(true);
});

it("does things in any order, and then asks what is next with the skipped one first", async () => {
  await show(workout([set("a", 100)], [set("b", 45)], [set("c", 60)], [set("d", 70)]));
  const title = () => host.querySelector(".focus-title h2")!.textContent;
  // In order it just moves on.
  await tap(log());
  await wait(500);
  expect(title()).toBe("Exercise 1");
  // That machine is taken.
  await tap(button("Do another"));
  await tap(button(/^3Exercise 2/));
  expect(title()).toBe("Exercise 2");
  await tap(log());
  await wait(500);
  // Too soon to be an answer.
  await tap(button(/^4Exercise 3/));
  expect(title()).toBe("Exercise 2");
  await wait(400);
  const next = host.querySelector('dialog[aria-label="What’s next?"]')!;
  expect([...next.querySelectorAll("strong")].map((item) => item.textContent)).toEqual(["Exercise 1", "Exercise 3"]);
  expect(next.querySelector("small")!.textContent).toContain("Skipped earlier");
  await tap(button(/^4Exercise 3/));
  expect(title()).toBe("Exercise 3");
  await tap(log());
  await wait(500);
  // One left: nothing to ask.
  expect(host.querySelector("dialog")).toBeNull();
  expect(title()).toBe("Exercise 1");
});

it("returns to a busy station after the next exercise without logging or reordering it", async () => {
  await show(workout([set("a", 100)], [set("b", 50), set("c", 50)], [set("d", 30)]));
  await tap(button("Do later"));
  expect(host.textContent).toContain("Exercise 1");
  await tap(log());
  await wait(800);
  expect(host.textContent).toContain("Exercise 1");
  await tap(log());
  await wait(800);
  expect(host.textContent).toContain("Exercise 0");
  expect(latest.workout!.exercises.map(item => item.sets.map(entry => entry.completed))).toEqual([[false], [true, true], [false]]);
});

it("resumes the unfinished set and returns to the postponed station after a full reload", async () => {
  await show(workout([set("a", 100)], [set("b", 50), set("c", 50)], [set("d", 30)]));
  await tap(button("Do later"));
  await tap(log());
  await wait(800);
  const saved = latest.workout!;
  await act(async () => root.render(null));
  await show(saved);
  expect(host.querySelector("h2")?.textContent).toBe("Exercise 1");
  expect(log().textContent).toBe("Log set 2");
  expect(host.textContent).toContain("1/4 sets");
  await tap(log());
  // Close before the slide to the next exercise finishes.
  const second = latest.workout!;
  await act(async () => root.render(null));
  await show(second);
  expect(host.querySelector("h2")?.textContent).toBe("Exercise 0");
  expect(host.textContent).toContain("2/4 sets");
});

it("ignores a different workout's position and sets completed on another device", async () => {
  const original = workout([set("a", 100)], [set("b", 50)], [set("c", 30)]);
  await show(original);
  await tap(button("Next exercise"));
  await act(async () => root.render(null));
  await show({ ...original, id: "different" });
  expect(host.querySelector("h2")?.textContent).toBe("Exercise 0");
  await tap(button("Next exercise"));
  await act(async () => root.render(null));
  await show({ ...workout([set("a", 100)], [set("b", 50, true)], [set("c", 30)]), id: "different" });
  expect(host.querySelector("h2")?.textContent).toBe("Exercise 0");
});
