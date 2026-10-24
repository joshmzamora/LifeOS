// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { GymState, GymWorkoutLog } from "@/lib/gym/gym-model";
import { GymHistoryView } from "./gym-history-view";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

function mountHistory(cardioCompleted = true) {
  const workout: GymWorkoutLog = {
    id: "workout-1",
    name: "Push",
    startedAt: "2026-10-20T15:00:00Z",
    endedAt: "2026-10-20T16:00:00Z",
    restSeconds: 90,
    notes: "",
    exercises: [
      {
        id: "exercise-1", exerciseId: "bench-press", name: "Bench Press", notes: "",
        sets: [{ id: "set-1", weight: 135, reps: 8, rpe: null, completed: true }],
      },
      {
        id: "exercise-2", exerciseId: "run", name: "Run", notes: "",
        sets: [{
          id: "set-2", weight: null, reps: null, rpe: null, completed: cardioCompleted,
          cardio: { durationSeconds: 600, distanceKm: 1.5, inclinePercent: 2, calories: 90 },
        }],
      },
    ],
  };
  const state: GymState = {
    version: 1, unit: "lb", routines: [], customExercises: [],
    activeWorkout: null, history: [workout], bodyweight: [], location: null,
  };
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const onUpdateHistory = vi.fn();
  function Harness() {
    const [expanded, setExpanded] = useState<string | null>(null);
    return createElement(GymHistoryView, {
      state, expandedHistoryId: expanded, onExpandedHistoryId: setExpanded,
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
    cleanup: () => { act(() => root.unmount()); host.remove(); },
  };
}

describe("Gym History mobile number editing", () => {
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
});
