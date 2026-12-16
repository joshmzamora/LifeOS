// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ActiveGymWorkout, GymSet, GymState, GymWorkoutExercise, GymWorkoutLog } from "@/lib/gym/gym-model";
import { GymHistoryView } from "./gym-history-view";
import { GymActiveExerciseCard } from "./gym-active-exercise-card";
import { GymActiveWorkoutView } from "./gym-active-workout-view";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import { PreferencesProvider } from "@/lib/preferences/use-lifeos-preferences";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

function mountHistory(cardioCompleted = true, withNotes = false, cardioSeconds = 600, historyCount = 1) {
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
});

describe("Gym active Previous rendering", () => {
  it("reuses one history lookup across set input edits without losing focus or fallback labels", () => {
    const priorSet = (id: string, weight: number, completed: boolean): GymSet =>
      ({ id, weight, reps: 8, rpe: null, completed });
    const historical = (weight: number): GymWorkoutLog => ({
      id: "prior", name: "Push", startedAt: "2026-10-20T15:00:00Z",
      endedAt: "2026-10-20T16:00:00Z", restSeconds: 90, notes: "",
      exercises: [{ id: "prior-exercise", exerciseId: "bench-press", name: "Bench Press", notes: "",
        sets: [priorSet("prior-first", weight, true), priorSet("prior-incomplete", 225, false)] }],
    });
    const exercise: GymWorkoutExercise = {
      id: "live-exercise", exerciseId: "bench-press", name: "Bench Press", notes: "",
      sets: [{ id: "set-1", weight: null, reps: null, rpe: null, completed: false },
        { id: "set-2", weight: null, reps: null, rpe: null, completed: false }],
    };
    let scans = 0;
    const history = new Proxy([historical(135)], {
      get(target, key, receiver) {
        if (key === Symbol.iterator) scans++;
        return Reflect.get(target, key, receiver);
      },
    });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const noop = vi.fn();
    const onFillPrevious = vi.fn();
    const updates: Array<{ setId: string; patch: Partial<GymSet> }> = [];
    function Harness({ entries }: { entries: GymWorkoutLog[] }) {
      const [draft, setDraft] = useState(exercise);
      return createElement(GymActiveExerciseCard, {
        exercise: draft, exerciseIndex: 0, groupLabel: null, muscleLabel: "Chest", unit: "lb",
        history: entries, isCardio: false, swipeOffsets: {}, focusedSetId: null, weightStep: 5,
        onOpenActions: noop, onPointerDown: noop, onPointerMove: noop, onPointerFinish: noop,
        onCycleSetType: noop, onFillPrevious, onRegisterInput: noop, onFocusSet: noop,
        onUpdateSet: (_exerciseId: string, setId: string, patch: Partial<GymSet>) => {
          updates.push({ setId, patch });
          setDraft((current) => ({
            ...current, sets: current.sets.map((set) => set.id === setId ? { ...set, ...patch } : set),
          }));
        },
        onInputKey: noop, onCompleteSet: noop, onAdjustWeight: noop,
        onOpenPlate: noop, onAddSet: noop, onNotesChange: noop,
      });
    }
    try {
      act(() => root.render(createElement(Harness, { entries: history })));
      const previous = () => [...host.querySelectorAll<HTMLButtonElement>('button[aria-label^="Copy previous set"]')];
      expect(previous().map((button) => button.textContent)).toEqual(["135 × 8", "135 × 8"]);
      expect(scans).toBe(1);

      const weight = host.querySelector<HTMLInputElement>('[aria-label="Bench Press set 1 weight"]')!;
      act(() => weight.focus());
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(weight, "2.");
        weight.dispatchEvent(new Event("input", { bubbles: true }));
      });
      expect(updates).toEqual([{ setId: "set-1", patch: { weight: 2 } }]);
      expect(weight.value).toBe("2.");
      expect(document.activeElement).toBe(weight);
      expect(scans).toBe(1);
      expect(previous().map((button) => button.textContent)).toEqual(["135 × 8", "135 × 8"]);
      act(() => previous()[1].click());
      expect(onFillPrevious).toHaveBeenCalledWith("live-exercise", "set-2", 1);

      act(() => root.render(createElement(Harness, { entries: [historical(155)] })));
      expect(previous().map((button) => button.textContent)).toEqual(["155 × 8", "155 × 8"]);
      expect(document.activeElement).toBe(weight);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});

describe("Gym active cardio copy controls", () => {
  it("disables unavailable Previous and labels each interval while preserving seconds", () => {
    const exercise = {
      id: "exercise-1", exerciseId: "treadmill", name: "Treadmill", notes: "",
      sets: [
        { id: "set-1", weight: null, reps: null, rpe: null, completed: false,
          cardio: { durationSeconds: 75, distanceKm: 0.2 } },
        { id: "set-2", weight: null, reps: null, rpe: null, completed: false,
          cardio: { durationSeconds: 1, distanceKm: 0.1 } },
      ],
    };
    const html = renderToStaticMarkup(createElement(PreferencesProvider, { value: { ...DEFAULT_PREFERENCES, gymLayout: "detailed" } }, createElement(GymActiveExerciseCard, {
      exercise, exerciseIndex: 0, groupLabel: null, muscleLabel: "Cardio", unit: "lb",
      history: [], isCardio: true, swipeOffsets: {}, focusedSetId: null, weightStep: 5,
      onOpenActions: vi.fn(), onPointerDown: vi.fn(), onPointerMove: vi.fn(), onPointerFinish: vi.fn(),
      onCycleSetType: vi.fn(), onFillPrevious: vi.fn(), onRegisterInput: vi.fn(), onFocusSet: vi.fn(),
      onUpdateSet: vi.fn(), onInputKey: vi.fn(), onCompleteSet: vi.fn(), onAdjustWeight: vi.fn(),
      onOpenPlate: vi.fn(), onAddSet: vi.fn(), onNotesChange: vi.fn(),
    })));
    const host = document.createElement("div");
    host.innerHTML = html;
    const previous = host.querySelectorAll<HTMLButtonElement>(".gym-cardio-previous");
    expect(previous).toHaveLength(2);
    expect([...previous].every((button) => button.disabled)).toBe(true);
    expect(host.querySelector<HTMLInputElement>('[aria-label="Treadmill interval 1 duration in minutes"]')?.value).toBe("1.25");
    expect(host.querySelector<HTMLInputElement>('[aria-label="Treadmill interval 2 duration in minutes"]')?.value).toBe("0.0167");
    expect(host.querySelector<HTMLInputElement>('[aria-label="Treadmill interval 2 incline percentage"]')).not.toBeNull();
    expect(host.querySelector<HTMLInputElement>('[aria-label="Treadmill interval 2 calories"]')).not.toBeNull();
    expect(host.querySelector<HTMLTextAreaElement>('[aria-label="Notes for Treadmill"]')).not.toBeNull();
  });

  it("renders duration and Previous for recovered cardio without a library definition", () => {
    const active: ActiveGymWorkout = {
      id: "recovered", name: "Recovered workout", startedAt: "2026-10-20T15:00:00Z",
      restSeconds: 90, notes: "", exercises: [
        { id: "orphan-cardio", exerciseId: "deleted-cardio", name: "Old Cardio", notes: "",
          sets: [{ id: "interval", weight: null, reps: null, rpe: null, completed: false,
            cardio: { durationSeconds: 75, distanceKm: 0.2 } }] },
        { id: "orphan-strength", exerciseId: "deleted-strength", name: "Old Strength", notes: "",
          sets: [{ id: "strength-set", weight: 100, reps: 8, rpe: null, completed: false }] },
      ],
    };
    const state: GymState = { version: 1, unit: "lb", routines: [], customExercises: [],
      activeWorkout: active, history: [], bodyweight: [], location: null };
    const callback = vi.fn();
    const html = renderToStaticMarkup(createElement(GymActiveWorkoutView, {
      active, state, clock: Date.parse(active.startedAt) + 60_000, prToast: null,
      warning: null, saveFailed: false, deletedSet: false, onUndoDeleteSet: callback,
      syncConflict: false, onResolveSyncConflict: callback, recovering: false, recoveryStatus: null,
      library: [], swipeOffsets: {}, focusedSetId: null, weightStep: 5,
      onClose: callback, onRename: callback, onFinish: callback, onDiscard: callback,
      onOpenActions: callback, onPointerDown: callback, onPointerMove: callback, onPointerFinish: callback,
      onCycleSetType: callback, onFillPrevious: callback, onRegisterInput: callback,
      onFocusSet: callback, onUpdateSet: callback, onInputKey: callback, onCompleteSet: callback,
      onAdjustWeight: callback, onOpenPlate: callback, onAddSet: callback,
      onExerciseNotes: callback, onAddExercise: callback, onWorkoutNotes: callback,
      exerciseTarget: false, exerciseQuery: "", filteredExercises: [], onExerciseQuery: callback,
      onCloseExercisePicker: callback, onSelectExercise: callback, onCreateExercise: callback,
      exerciseMenuId: null, onCloseExerciseMenu: callback, onMoveExercise: callback,
      onToggleSuperset: callback, onOpenPlateForExercise: callback, onRemoveExercise: callback,
      plateCalc: null, onPlateTarget: callback, onPlateBar: callback, onClosePlate: callback, onUsePlate: callback,
    }));
    const host = document.createElement("div");
    host.innerHTML = html;
    expect(host.querySelector<HTMLInputElement>('[aria-label="Old Cardio interval 1 duration in minutes"]')?.value).toBe("1.25");
    expect(host.querySelector<HTMLButtonElement>('[aria-label="Copy previous interval for Old Cardio, interval 1"]')).not.toBeNull();
    expect(host.querySelector<HTMLInputElement>('[aria-label="Old Cardio set 1 reps"]')).toBeNull();
    expect(host.querySelector<HTMLInputElement>('[aria-label="Old Strength set 1 reps"]')).not.toBeNull();
  });
});
