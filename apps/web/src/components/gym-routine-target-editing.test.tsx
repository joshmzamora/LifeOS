// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { EXERCISE_LIBRARY, type GymState } from "@/lib/gym/gym-model";
import { GymRoutinesView } from "./gym-routines-view";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

function mountEditor() {
  const onUpdateRoutineTarget = vi.fn();
  const state: GymState = {
    version: 1,
    unit: "lb",
    routines: [{
      id: "routine-1",
      name: "Push",
      exerciseIds: ["bench-press"],
      restSeconds: 90,
      targets: { "bench-press": { sets: 3, minReps: 8, maxReps: 12 } },
    }],
    customExercises: [],
    activeWorkout: null,
    history: [],
    bodyweight: [],
    location: null,
  };
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(createElement(GymRoutinesView, {
    state,
    library: EXERCISE_LIBRARY,
    editingRoutineId: "routine-1",
    panel: "mine",
    newRoutineName: "",
    importNotice: null,
    saveFailed: false,
    onPanelChange: vi.fn(),
    onStartRoutine: vi.fn(),
    onEditingRoutineId: vi.fn(),
    onNewRoutineName: vi.fn(),
    onAddRoutine: vi.fn(),
    onUpdateRoutine: vi.fn(),
    onUpdateRoutineTarget,
    onMoveRoutine: vi.fn(),
    onMoveRoutineExercise: vi.fn(),
    onRemoveRoutineExercise: vi.fn(),
    onOpenRoutineExercisePicker: vi.fn(),
    onDeleteRoutine: vi.fn(),
    onCopyJoelProgram: vi.fn(),
  })));
  const input = (name: string) => {
    const found = host.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`);
    if (!found) throw new Error(`Missing routine target input: ${name}`);
    return found;
  };
  const type = (field: HTMLInputElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (!setter) throw new Error("Missing input value setter");
    act(() => {
      setter.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  return {
    input, type, onUpdateRoutineTarget,
    cleanup: () => { act(() => root.unmount()); host.remove(); },
  };
}

describe("mobile Gym routine target editing", () => {
  it("lets users clear and replace a rep target without changing the saved target mid-entry", () => {
    const editor = mountEditor();
    try {
      const min = editor.input("Bench Press minimum reps");
      act(() => min.focus());
      editor.type(min, "");
      expect(min.value).toBe("");
      expect(editor.onUpdateRoutineTarget).not.toHaveBeenCalled();
      editor.type(min, "10");
      expect(min.value).toBe("10");
      expect(editor.onUpdateRoutineTarget).not.toHaveBeenCalled();
      act(() => min.blur());
      expect(editor.onUpdateRoutineTarget).toHaveBeenCalledExactlyOnceWith("routine-1", "bench-press", "minReps", 10);
    } finally { editor.cleanup(); }
  });

  it("keeps empty and zero entries from overwriting a target and clamps completed values", () => {
    const editor = mountEditor();
    try {
      const max = editor.input("Bench Press maximum reps");
      act(() => max.focus());
      editor.type(max, "");
      act(() => max.blur());
      expect(max.value).toBe("12");
      expect(editor.onUpdateRoutineTarget).not.toHaveBeenCalled();

      act(() => max.focus());
      editor.type(max, "0");
      act(() => max.blur());
      expect(editor.onUpdateRoutineTarget).not.toHaveBeenCalled();

      act(() => max.focus());
      editor.type(max, "150");
      act(() => max.blur());
      expect(editor.onUpdateRoutineTarget).toHaveBeenCalledExactlyOnceWith("routine-1", "bench-press", "maxReps", 100);
    } finally { editor.cleanup(); }
  });

  it("commits sets when the mobile keyboard Done key sends Enter", () => {
    const editor = mountEditor();
    try {
      const sets = editor.input("Bench Press sets");
      act(() => sets.focus());
      editor.type(sets, "5");
      act(() => sets.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
      expect(editor.onUpdateRoutineTarget).toHaveBeenCalledExactlyOnceWith("routine-1", "bench-press", "sets", 5);
    } finally { editor.cleanup(); }
  });
});
