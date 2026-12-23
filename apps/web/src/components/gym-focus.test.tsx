// @vitest-environment jsdom
import { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
  const change = (setId: string, patch: Partial<GymSet>) => setActive((current) => ({ ...current, exercises: current.exercises.map((exercise) => ({ ...exercise, sets: exercise.sets.map((item) => item.id === setId ? { ...item, ...patch } : item) })) }));
  return <GymFocus active={active} state={defaultGymStateForProfile("josh")} library={[]} clock={0} weightStep={5} record={null} warning={null}
    stop={stop} onStop={setStop} onClose={vi.fn()} onList={vi.fn()} onFinish={onFinish}
    onAddSet={(id) => setActive((current) => ({ ...current, exercises: current.exercises.map((exercise) => exercise.id === id ? { ...exercise, sets: [...exercise.sets, set("new", 100)] } : exercise) }))}
    onUpdateSet={(_, id, patch) => change(id, patch)}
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
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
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
