// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { GymState, GymWorkoutLog } from "@/lib/gym/gym-model";
import { GymHistoryView } from "./gym-history-view";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

function mountHistory(cardioCompleted = true, withNotes = false, cardioSeconds = 600, historyCount = 1, skippedTreadmill = false) {
  const workout: GymWorkoutLog = {
    id: "workout-1",
    name: "Push",
    startedAt: "2026-10-20T15:00:00Z",
    endedAt: "2026-10-20T16:00:00Z",
    restSeconds: 90,
    notes: withNotes ? "Keep the session controlled" : "",
    exercises: [
      {
        id: "exercise-1", exerciseId: "bench-press", name: "Bench Press", notes: withNotes ? "Pause at the bottom" : "",
        sets: [{ id: "set-1", weight: 135, reps: 8, rpe: null, completed: true }],
      },
      {
        id: "exercise-2", exerciseId: "run", name: "Run", notes: "",
        sets: [{
          id: "set-2", weight: null, reps: null, rpe: null, completed: cardioCompleted,
          cardio: { durationSeconds: cardioSeconds, distanceKm: 1.5, inclinePercent: 2, calories: 90 },
        }],
      },
    ],
  };
  if (skippedTreadmill) workout.exercises.push({
    id: "exercise-3", exerciseId: "treadmill", name: "Treadmill", notes: "",
    sets: [{ id: "set-3", weight: null, reps: null, rpe: null, completed: false, type: "working" }],
  });
  const state: GymState = {
    version: 1, unit: "lb", routines: [], customExercises: [],
    activeWorkout: null, history: [workout, ...Array.from({ length: historyCount - 1 }, (_, index) => ({ ...workout, id: "past-" + index, name: "Past " + index }))], bodyweight: [], location: null,
  };
  const host = document.createElement("div");
  host.className = "gym-surface_mainScroll";
  Object.defineProperty(host, "clientHeight", { configurable: true, value: 640 });
  Object.defineProperty(host, "getBoundingClientRect", { configurable: true, value: () => ({ x: 0, y: 0, top: 0, left: 0, right: 420, bottom: 640, width: 420, height: 640, toJSON: () => ({}) }) });
  host.scrollTo = vi.fn();
  document.body.appendChild(host);
  const root = createRoot(host);
  let prependWorkout = () => {};
  const onUpdateHistory = vi.fn();
  function Harness() {
    const [expanded, setExpanded] = useState<string | null>(null);
    const [gymState, setGymState] = useState(state);
    prependWorkout = () => setGymState(current => ({
      ...current,
      history: [{ ...workout, id: "newest", name: "New workout", endedAt: "2026-10-21T16:00:00Z" }, ...current.history],
    }));
    return createElement(GymHistoryView, {
      state: gymState, expandedHistoryId: expanded, onExpandedHistoryId: setExpanded,
      onRepeatWorkout: vi.fn(), onDeleteHistory: vi.fn(), onUpdateHistory,
      deletedWorkout: null, onRestoreDeleted: vi.fn(), onExportGymBackup: vi.fn(),
      onImportGymBackup: vi.fn(async () => {}), finishedWorkoutId: null, onUndoFinish: vi.fn(),
    });
  }
  act(() => root.render(createElement(Harness)));
  const open = () => {
    const button = host.querySelector<HTMLButtonElement>(".gym-history-quick-edit");
    if (!button) throw new Error("Missing history edit action");
    act(() => button.click());
  };
  const input = (label: string) => {
    const field = [...host.querySelectorAll<HTMLInputElement>("input")].find((node) => node.getAttribute("aria-label") === label);
    if (!field) throw new Error("Missing history input: " + label);
    return field;
  };
  const type = (field: HTMLInputElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (!setter) throw new Error("Missing input value setter");
    act(() => {
      setter.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const save = () => {
    const button = host.querySelector<HTMLButtonElement>(".gym-history-edit-actions button[type=submit]");
    if (!button) throw new Error("Missing save action");
    act(() => button.click());
  };
  return {
    host, open, input, type, save, onUpdateHistory,
    prepend: () => act(() => prependWorkout()),
    scrollTo: host.scrollTo as ReturnType<typeof vi.fn>,
    cleanup: () => { act(() => root.unmount()); host.remove(); },
  };
}

describe("Gym History mobile number editing", () => {
  it("edits a skipped treadmill set as cardio", () => {
    const view = mountHistory(true, false, 600, 1, true);
    try {
      view.open();
      expect(() => view.input("Treadmill set 1 reps")).toThrow();
      const done = [...view.host.querySelectorAll<HTMLInputElement>(".gym-history-edit-exercise input[type=checkbox]")].at(-1)!;
      act(() => done.click());
      view.save();
      expect(view.onUpdateHistory).not.toHaveBeenCalled();
      view.type(view.input("Treadmill set 1 minutes"), "20");
      view.type(view.input("Treadmill set 1 distance"), "3");
      view.save();
      expect(view.onUpdateHistory.mock.calls[0][0].exercises[2].sets[0])
        .toMatchObject({ completed: true, weight: null, reps: null, cardio: { durationSeconds: 1_200, distanceKm: 3 } });
    } finally { view.cleanup(); }
  });
  it("keeps a large history windowed without losing an expanded workout's edit form", () => {
    vi.useFakeTimers();
    const view = mountHistory(true, false, 600, 250);
    try {
      expect(view.host.querySelectorAll(".gym-history-card-top").length).toBeLessThan(250);
      expect(view.host.querySelectorAll(".gym-history-card-top").length).toBeGreaterThan(0);
      view.open();
      const weight = view.input("Bench Press set 1 weight");
      view.type(weight, "142.5");
      view.host.scrollTop = 18_000;
      act(() => view.host.dispatchEvent(new Event("scroll")));
      expect(view.host.textContent).toContain("Past 248");
      expect(view.host.querySelectorAll(".gym-history-card-top").length).toBeLessThan(250);
      expect(view.input("Bench Press set 1 weight")).toBe(weight);
      expect(weight.value).toBe("142.5");
      view.save();
      expect(view.onUpdateHistory).toHaveBeenCalledOnce();
    } finally { view.cleanup(); vi.useRealTimers(); }
  });
  it("searches every workout and its exercise data, including virtualized records, while retaining an unsaved edit", () => {
    const view = mountHistory(true, false, 600, 250);
    try {
      view.open();
      const draft = view.input("Bench Press set 1 weight");
      view.type(draft, "142.5");
      const search = view.input("Search workout history");
      view.type(search, "Past 248");
      expect(view.host.textContent).toContain("1 found");
      expect(view.host.textContent).toContain("Past 248");
      expect(view.host.querySelectorAll("[data-workout-id]").length).toBe(2);
      expect(view.input("Bench Press set 1 weight")).toBe(draft);
      expect(draft.value).toBe("142.5");
      view.type(search, "Run");
      expect(view.host.textContent).toContain("250 found");
      expect(view.host.querySelectorAll("[data-workout-id]").length).toBeLessThan(250);
      view.type(search, "no such workout");
      expect(view.host.textContent).toContain("0 found");
      expect(view.input("Bench Press set 1 weight")).toBe(draft);
      view.type(search, "");
      expect(view.host.querySelectorAll("[data-workout-id]").length).toBeLessThan(250);
      expect(draft.value).toBe("142.5");
    } finally { view.cleanup(); }
  });
  it("tabs forward and backward between cards without skipping the last control", () => {
    const view = mountHistory(true, false, 600, 4);
    try {
      const cards = view.host.querySelectorAll<HTMLElement>("[data-workout-id]");
      const firstEdit = cards[0].querySelector<HTMLButtonElement>(".gym-history-quick-edit")!;
      const secondSummary = cards[1].querySelector<HTMLButtonElement>(".gym-surface_historySummary")!;
      view.scrollTo.mockClear();
      act(() => firstEdit.focus());
      act(() => firstEdit.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })));
      expect(document.activeElement).toBe(secondSummary);
      act(() => secondSummary.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true })));
      expect(document.activeElement).toBe(firstEdit);
      // Adjacent cards are mounted; no virtualizer scroll command is needed.
      expect(view.scrollTo).not.toHaveBeenCalled();
    } finally { view.cleanup(); }
  });
  it("keeps workouts in chronological pairs on desktop, including when one is expanded", () => {
    const previousMatchMedia = window.matchMedia;
    const matchMedia = vi.fn((query: string) => ({
      matches: query === "(min-width: 900px)", addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
    vi.stubGlobal("matchMedia", matchMedia);
    const view = mountHistory(true, false, 600, 8);
    try {
      const first = view.host.querySelector<HTMLElement>('[data-index="0"]')!;
      expect([...first.querySelectorAll<HTMLElement>("[data-workout-id]")].map(card => card.dataset.workoutId))
        .toEqual(["workout-1", "past-0"]);
      expect(first.style.gridTemplateColumns).toContain("repeat(2");
      const summary = first.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
      act(() => summary.click());
      const after = view.host.querySelector<HTMLElement>('[data-index="0"]')!;
      expect([...after.querySelectorAll<HTMLElement>("[data-workout-id]")].map(card => card.dataset.workoutId))
        .toEqual(["workout-1", "past-0"]);
    } finally {
      view.cleanup();
      if (previousMatchMedia) vi.stubGlobal("matchMedia", previousMatchMedia);
      else Reflect.deleteProperty(window, "matchMedia");
    }
  });
  it("keeps the visible workout anchored when a newly finished session is prepended", () => {
    const view = mountHistory(true, false, 600, 250);
    try {
      // The jsdom scroller needs a synthetic scroll extent for TanStack's clamp.
      Object.defineProperty(view.host, "scrollHeight", { configurable: true, value: 250 * 100 });
      view.host.scrollTop = 960;
      act(() => view.host.dispatchEvent(new Event("scroll")));
      view.scrollTo.mockClear();
      view.prepend();
      expect(view.scrollTo).toHaveBeenCalled();
      expect(view.scrollTo.mock.calls[0]?.[0]?.top).toBeGreaterThan(960);
      expect(view.host.querySelectorAll("[data-workout-id]").length).toBeLessThan(251);
    } finally { view.cleanup(); }
  });
  it("shows saved workout and exercise notes and precise cardio intervals when expanded", () => {
    const view = mountHistory(true, true, 75);
    try {
      const summary = view.host.querySelector<HTMLButtonElement>('[aria-expanded="false"]');
      expect(summary).not.toBeNull();
      act(() => summary?.click());
      expect(view.host.textContent).toContain("Keep the session controlled");
      expect(view.host.textContent).toContain("Pause at the bottom");
      expect(view.host.textContent).toContain("1 min 15 sec");
    } finally { view.cleanup(); }
  });

  it("keeps fractional weights editable and does not save when the keyboard Done key is pressed", () => {
    const view = mountHistory();
    try {
      view.open();
      const weight = view.input("Bench Press set 1 weight");
      act(() => weight.focus());
      view.type(weight, "2.");
      expect(weight.value).toBe("2.");
      view.type(weight, "2.5");
      expect(weight.value).toBe("2.5");
      act(() => weight.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
      expect(document.activeElement).not.toBe(weight);
      expect(view.onUpdateHistory).not.toHaveBeenCalled();

      const reps = view.input("Bench Press set 1 reps");
      act(() => reps.focus());
      view.type(reps, "10");
      act(() => reps.blur());
      view.save();
      const saved = view.onUpdateHistory.mock.calls[0]?.[0] as GymWorkoutLog;
      expect(saved.exercises[0].sets[0].weight).toBe(2.5);
      expect(saved.exercises[0].sets[0].reps).toBe(10);
    } finally { view.cleanup(); }
  });

  it("preserves partial cardio decimals and saves their numeric equivalents", () => {
    const view = mountHistory();
    try {
      view.open();
      const minutes = view.input("Run set 1 minutes");
      act(() => minutes.focus());
      view.type(minutes, "1.");
      expect(minutes.value).toBe("1.");
      view.type(minutes, "1.5");
      expect(minutes.value).toBe("1.5");
      act(() => minutes.blur());

      const distance = view.input("Run set 1 distance");
      act(() => distance.focus());
      view.type(distance, "2.");
      expect(distance.value).toBe("2.");
      view.type(distance, "2.75");
      act(() => distance.blur());
      view.save();
      const saved = view.onUpdateHistory.mock.calls[0]?.[0] as GymWorkoutLog;
      expect(saved.exercises[1].sets[0].cardio?.durationSeconds).toBe(90);
      expect(saved.exercises[1].sets[0].cardio?.distanceKm).toBe(2.75);
    } finally { view.cleanup(); }
  });

  it("displays and saves a one-second interval without introducing fractional seconds", () => {
    const view = mountHistory(true, false, 1);
    try {
      view.open();
      const minutes = view.input("Run set 1 minutes");
      expect(minutes.value).toBe("0.0167");
      act(() => minutes.focus());
      view.type(minutes, "0.0167");
      act(() => minutes.blur());
      view.save();
      const saved = view.onUpdateHistory.mock.calls[0]?.[0] as GymWorkoutLog;
      expect(saved.exercises[1].sets[0].cardio?.durationSeconds).toBe(1);
    } finally { view.cleanup(); }
  });

  it("keeps a cleared incomplete cardio duration empty instead of silently turning it into zero", () => {
    const view = mountHistory(false);
    try {
      view.open();
      const minutes = view.input("Run set 1 minutes");
      act(() => minutes.focus());
      view.type(minutes, "");
      expect(minutes.value).toBe("");
      act(() => minutes.blur());
      view.save();
      const saved = view.onUpdateHistory.mock.calls[0]?.[0] as GymWorkoutLog;
      expect(saved.exercises[1].sets[0].cardio?.durationSeconds).toBeNull();
    } finally { view.cleanup(); }
  });

  it("still rejects a missing duration on completed cardio sets", () => {
    const view = mountHistory();
    try {
      view.open();
      const minutes = view.input("Run set 1 minutes");
      act(() => minutes.focus());
      view.type(minutes, "");
      act(() => minutes.blur());
      view.save();
      expect(view.onUpdateHistory).not.toHaveBeenCalled();
      expect(view.host.querySelector('[role="alert"]')?.textContent).toContain("Completed sets need");
    } finally { view.cleanup(); }
  });

  it("keeps unsaved edits when collapsing and reopening Edit via the pencil or hold menu", () => {
    const view = mountHistory();
    try {
      view.open();
      view.type(view.input("Edit workout name"), "Push heavy");
      view.type(view.input("Bench Press set 1 weight"), "155");

      // Collapse the card, then reopen via the pencil button.
      const summary = view.host.querySelector<HTMLButtonElement>("button[aria-expanded='true']")!;
      act(() => summary.click());
      expect(view.host.querySelector(".gym-history-editor")).toBeNull();
      expect(view.host.textContent).toContain("Unsaved edits");
      view.open();
      expect(view.input("Edit workout name").value).toBe("Push heavy");
      expect(view.input("Bench Press set 1 weight").value).toBe("155");

      // Collapse again, then reopen via the hold/context menu Edit action.
      HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; });
      HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.open = false; });
      act(() => view.host.querySelector<HTMLButtonElement>("button[aria-expanded='true']")!.click());
      const collapsed = view.host.querySelector<HTMLButtonElement>("button[aria-expanded='false']")!;
      act(() => collapsed.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })));
      const menuEdit = [...document.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "Edit");
      if (!menuEdit) throw new Error("Missing hold menu Edit action");
      act(() => menuEdit.click());
      expect(view.input("Edit workout name").value).toBe("Push heavy");
      expect(view.input("Bench Press set 1 weight").value).toBe("155");

      // Cancelling discards the draft so the next Edit starts from saved data.
      const cancel = [...view.host.querySelectorAll<HTMLButtonElement>(".gym-history-edit-actions button")].find((button) => button.textContent === "Cancel")!;
      act(() => cancel.click());
      expect(view.host.textContent).not.toContain("Unsaved edits");
      view.open();
      expect(view.input("Edit workout name").value).toBe("Push");
      expect(view.input("Bench Press set 1 weight").value).toBe("135");
    } finally { view.cleanup(); }
  });

  it("shows an error instead of silently ignoring a whitespace-only workout name", () => {
    const view = mountHistory();
    try {
      view.open();
      view.type(view.input("Edit workout name"), "   ");
      view.save();
      expect(view.onUpdateHistory).not.toHaveBeenCalled();
      expect(view.host.querySelector('[role="alert"]')?.textContent).toContain("name");
    } finally { view.cleanup(); }
  });
});
