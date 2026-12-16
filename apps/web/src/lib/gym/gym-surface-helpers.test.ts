import { describe, expect, it } from "vitest";
import { defaultGymStateForProfile, type GymSet, type GymWorkoutLog } from "@/lib/gym/gym-model";
import {
  cardioDurationLabel,
  cardioMinutesInputValue,
  cardioSecondsFromMinutes,
  convertBodyweightDraft,
  convertSetUnit,
  convertWorkoutLogUnit,
  hasRequiredGymSetValues,
  incrementWorkoutSetWeight,
  millisecondsUntilWorkoutMinuteChange,
  patchGymSet,
  plateBreakdown,
  previousRoutineLog,
  previousSet,
  previousSetsForExercise,
  previousSetLabel,
  recordFinishedWorkout,
  roundWeight,
  setCompletionAction,
  setBadge,
  setTypeName,
} from "./gym-surface-helpers";

function set(overrides: Partial<GymSet> = {}): GymSet {
  return {
    id: "set-1",
    weight: 135,
    reps: 8,
    rpe: null,
    completed: false,
    ...overrides,
  };
}

describe("Gym surface helpers", () => {
  it("records one finished workout even when Finish is invoked twice before React renders", () => {
    const state = defaultGymStateForProfile("josh");
    const active = {
      id: "session-quick-finish",
      name: "Upper",
      startedAt: "2026-11-02T15:00:00.000Z",
      restSeconds: 90,
      notes: "",
      exercises: [{ id: "exercise-1", exerciseId: "bench-press", name: "Bench Press", notes: "", sets: [set({ completed: true })] }],
    };
    const original = { ...state, activeWorkout: active };
    const log = { ...active, endedAt: "2026-11-02T15:15:00.000Z" };
    const once = recordFinishedWorkout(original, log);
    expect(once.history.filter((item) => item.id === active.id)).toHaveLength(1);
    expect(once.activeWorkout).toBeNull();
    expect(recordFinishedWorkout(once, log)).toBe(once);
    expect(recordFinishedWorkout({ ...original, activeWorkout: { ...active, id: "another-session" } }, log).history).toHaveLength(0);
  });

  it("accumulates rapid +5 and -5 adjustments against the current workout", () => {
    const active = {
      id: "session-weight",
      name: "Upper",
      startedAt: "2026-11-02T15:00:00.000Z",
      restSeconds: 90,
      notes: "",
      exercises: [{ id: "exercise-1", exerciseId: "bench-press", name: "Bench Press", notes: "", sets: [set({ weight: 100 })] }],
    };
    const plusFive = incrementWorkoutSetWeight(active, "exercise-1", "set-1", 5);
    const plusTen = incrementWorkoutSetWeight(plusFive, "exercise-1", "set-1", 5);
    expect(plusTen.exercises[0].sets[0].weight).toBe(110);
    expect(incrementWorkoutSetWeight(plusTen, "exercise-1", "set-1", -5).exercises[0].sets[0].weight).toBe(105);
    expect(incrementWorkoutSetWeight(active, "unknown", "set-1", 5)).toBe(active);
    expect(active.exercises[0].sets[0].weight).toBe(100);
  });

  it("adds the 1.25 kg small step without drifting", () => {
    let workout = {
      id: "session-kg", name: "Upper", startedAt: "2026-11-02T15:00:00.000Z", restSeconds: 90, notes: "",
      exercises: [{ id: "exercise-1", exerciseId: "bench-press", name: "Bench Press", notes: "", sets: [set({ weight: 60 })] }],
    };
    const weights = [1, 2, 3, 4].map(() => {
      workout = incrementWorkoutSetWeight(workout, "exercise-1", "set-1", 1.25);
      return workout.exercises[0].sets[0].weight;
    });
    expect(weights).toEqual([61.25, 62.5, 63.75, 65]);
    expect(roundWeight(61.25)).toBe(61.25);
  });

  it("schedules the workout clock at the next rounded-minute boundary instead of every second", () => {
    const start = "2026-11-02T15:00:00.000Z";
    const base = Date.parse(start);
    expect(millisecondsUntilWorkoutMinuteChange(start, base)).toBe(30_025);
    expect(millisecondsUntilWorkoutMinuteChange(start, base + 29_000)).toBe(1_025);
    expect(millisecondsUntilWorkoutMinuteChange(start, base + 30_000)).toBe(60_025);
    expect(millisecondsUntilWorkoutMinuteChange(start, base + 90_000)).toBe(60_025);
  });

  it("makes Done and Enter idempotent without changing the explicit completion toggle", () => {
    expect(setCompletionAction(false, "complete")).toBe("complete");
    expect(setCompletionAction(true, "complete")).toBe("unchanged");
    expect(setCompletionAction(false, "toggle")).toBe("complete");
    expect(setCompletionAction(true, "toggle")).toBe("undo");
  });

  it("keeps valid logged strength sets completed but unlogs cleared or zero reps", () => {
    const original = set({ completed: true });
    expect(patchGymSet(original, { weight: 140 }, false)).toMatchObject({ completed: true, weight: 140, reps: 8 });
    expect(patchGymSet(original, { reps: null }, false)).toMatchObject({ completed: false, reps: null });
    expect(patchGymSet(original, { reps: 0 }, false)).toMatchObject({ completed: false, reps: 0 });
    expect(patchGymSet(original, { reps: 10 }, false).completed).toBe(true);
    expect(patchGymSet(original, { completed: false }, false).completed).toBe(false);
    expect(original).toMatchObject({ completed: true, reps: 8, weight: 135 });
  });

  it("unlogs cardio only when its required duration becomes invalid", () => {
    const original = set({ completed: true, reps: null, cardio: { durationSeconds: 75, distanceKm: 0.3 } });
    expect(hasRequiredGymSetValues(original, true)).toBe(true);
    expect(patchGymSet(original, { cardio: { durationSeconds: 75, distanceKm: null } }, true).completed).toBe(true);
    expect(patchGymSet(original, { cardio: { durationSeconds: null, distanceKm: 0.3 } }, true))
      .toMatchObject({ completed: false, cardio: { durationSeconds: null } });
    expect(patchGymSet(original, { cardio: { durationSeconds: 0, distanceKm: 0.3 } }, true).completed).toBe(false);
    expect(hasRequiredGymSetValues(set({ completed: true, reps: null }), true)).toBe(false);
    expect(hasRequiredGymSetValues(set({ completed: true, reps: Number.NaN }), false)).toBe(false);
    expect(original.cardio?.durationSeconds).toBe(75);
  });

  it("round-trips whole-second cardio intervals through readable minute inputs", () => {
    expect(cardioMinutesInputValue(null)).toBeNull();
    expect(cardioSecondsFromMinutes(null)).toBeNull();
    expect(cardioSecondsFromMinutes(0)).toBeNull();
    expect(cardioMinutesInputValue(1)).toBe(0.0167);
    expect(cardioMinutesInputValue(75)).toBe(1.25);
    expect(cardioSecondsFromMinutes(0.02)).toBeCloseTo(1.2);
    expect(cardioSecondsFromMinutes(0.025)).toBe(1.5);
    for (let seconds = 1; seconds <= 3_600; seconds += 1) {
      expect(cardioSecondsFromMinutes(cardioMinutesInputValue(seconds))).toBe(seconds);
    }
  });

  it("builds an exact per-side plate breakdown", () => {
    expect(plateBreakdown(225, 45, "lb")).toEqual({
      plates: [{ weight: 45, count: 2 }],
      remainder: 0,
    });
  });

  it("labels set types consistently", () => {
    expect(setBadge(set({ type: "warmup" }), 0)).toBe("W");
    expect(setBadge(set({ type: "drop" }), 1)).toBe("D");
    expect(setBadge(set({ type: "failure" }), 2)).toBe("F");
    expect(setBadge(set({ type: "working" }), 2)).toBe("3");
    expect(setTypeName("failure")).toBe("To failure");
  });

  it("restores deleted sets in the selected unit without changing cardio", () => {
    const original = set({
      cardio: { durationSeconds: 300, distanceKm: 1.5, inclinePercent: 2 },
    });
    const restored = convertSetUnit(original, "lb", "kg");
    expect(restored.weight).toBe(61.2);
    expect(restored.cardio).toEqual(original.cardio);
    expect(restored.reps).toBe(8);
    expect(original.weight).toBe(135);
    expect(convertSetUnit(restored, "kg", "lb").weight).toBeCloseTo(135, 0);
    expect(convertSetUnit(original, "lb", "lb")).toBe(original);
  });

  it("restores finished and deleted workout snapshots using current units", () => {
    const log: GymWorkoutLog = {
      id: "workout-2",
      name: "Push",
      startedAt: "2026-10-01T18:00:00.000Z",
      endedAt: "2026-10-01T19:00:00.000Z",
      restSeconds: 90,
      notes: "keep",
      exercises: [{
        id: "exercise-log-2",
        exerciseId: "bench-press",
        name: "Bench Press",
        notes: "slow reps",
        sets: [set({ completed: true })],
      }],
    };
    const restored = convertWorkoutLogUnit(log, "lb", "kg");
    expect(restored.exercises[0].sets[0].weight).toBe(61.2);
    expect(restored.exercises[0].sets[0].completed).toBe(true);
    expect(restored.exercises[0].notes).toBe("slow reps");
    expect(restored.notes).toBe("keep");
    expect(log.exercises[0].sets[0].weight).toBe(135);
    expect(convertWorkoutLogUnit(restored, "kg", "lb").exercises[0].sets[0].weight).toBeCloseTo(135, 0);
    expect(convertWorkoutLogUnit(log, "lb", "lb")).toBe(log);
  });

  it("uses the latest recorded set when showing previous performance", () => {
    const history: GymWorkoutLog[] = [{
      id: "workout-1",
      name: "Push",
      startedAt: "2026-10-01T18:00:00.000Z",
      endedAt: "2026-10-01T19:00:00.000Z",
      restSeconds: 90,
      notes: "",
      exercises: [{
        id: "exercise-log-1",
        exerciseId: "bench-press",
        name: "Bench Press",
        notes: "",
        sets: [set({ id: "a", weight: 185, reps: 5, completed: true })],
      }],
    }];

    expect(previousSetLabel(history, "bench-press", 0)).toBe("185 × 5");
  });

  it("never copies unfinished historical sets and falls back to older completed sessions", () => {
    const workout = (id: string, sets: GymSet[]): GymWorkoutLog => ({
      id, name: "Push", startedAt: "2026-10-01T18:00:00.000Z",
      endedAt: "2026-10-01T19:00:00.000Z", restSeconds: 90, notes: "",
      exercises: [{ id: `${id}-exercise`, exerciseId: "bench-press", name: "Bench Press", notes: "", sets }],
    });
    const history = [
      workout("newest", [set({ id: "unfinished", weight: 225, reps: 3 })]),
      workout("middle", [set({ id: "complete", weight: 185, reps: 5, completed: true }), set({ id: "draft", weight: 205, reps: 2 })]),
      workout("oldest", [set({ id: "older", weight: 135, reps: 8, completed: true })]),
    ];
    expect(previousSet(history, "bench-press", 0)?.id).toBe("complete");
    expect(previousSet(history, "bench-press", 1)?.id).toBe("complete");
    expect(previousSetLabel(history, "bench-press", 1)).toBe("185 × 5");
    expect(previousSetsForExercise(history, "bench-press", 3).map((item) => item?.id)).toEqual(["complete", "complete", "complete"]);
    expect(previousSetsForExercise([history[0]], "bench-press", 2)).toEqual([undefined, undefined]);
    const mixed = workout("mixed", [
      set({ id: "first", weight: 115, reps: 10, completed: true }),
      set({ id: "pending", weight: 225, reps: 2 }),
      set({ id: "last", weight: 145, reps: 8, completed: true }),
    ]);
    expect(previousSetsForExercise([mixed], "bench-press", 4).map((item) => item?.id))
      .toEqual(["first", "last", "last", "last"]);
    expect(previousSet([history[0]], "bench-press", 0)).toBeUndefined();
    expect(previousSet(history, "squat", 0)).toBeUndefined();
  });

  it("skips routine sessions with no completed sets", () => {
    const state = defaultGymStateForProfile("josh");
    const routineId = state.routines[0].id;
    const workout = (id: string, completed: boolean): GymWorkoutLog => ({
      id, routineId, name: "Upper A", startedAt: "2026-10-01T18:00:00.000Z",
      endedAt: "2026-10-01T19:00:00.000Z", restSeconds: 90, notes: "",
      exercises: [{ id: `${id}-exercise`, exerciseId: "bench-press", name: "Bench Press", notes: "",
        sets: [set({ completed })] }],
    });
    state.history = [workout("unfinished", false), workout("completed", true)];
    expect(previousRoutineLog(state, routineId)?.id).toBe("completed");
    expect(previousRoutineLog({ ...state, history: [state.history[0]] }, routineId)).toBeUndefined();
  });

  it("copies only completed cardio intervals when using Previous", () => {
    const completed = set({ id: "cardio-complete", weight: null, reps: null, completed: true,
      cardio: { durationSeconds: 75, distanceKm: 0.2, calories: 15 } });
    const draft = set({ id: "cardio-draft", weight: null, reps: null,
      cardio: { durationSeconds: 120, distanceKm: 0.4 } });
    const history: GymWorkoutLog[] = [{ id: "cardio-log", name: "Cardio", startedAt: "2026-10-01T18:00:00.000Z",
      endedAt: "2026-10-01T19:00:00.000Z", restSeconds: 90, notes: "",
      exercises: [{ id: "cardio-exercise", exerciseId: "treadmill", name: "Treadmill", notes: "", sets: [completed, draft] }] }];
    expect(previousSet(history, "treadmill", 1)?.cardio?.durationSeconds).toBe(75);
    expect(previousSet(history, "treadmill", 0)?.cardio?.calories).toBe(15);
  });

  it("converts an unfinished bodyweight entry along with its unit", () => {
    expect(convertBodyweightDraft("170", "lb", "kg")).toBe("77.1");
    expect(convertBodyweightDraft("77.1", "kg", "lb")).toBe("170");
    expect(convertBodyweightDraft("", "lb", "kg")).toBe("");
    expect(convertBodyweightDraft("  ", "lb", "kg")).toBe("  ");
    expect(convertBodyweightDraft("invalid", "lb", "kg")).toBe("invalid");
    expect(convertBodyweightDraft("170", "lb", "lb")).toBe("170");
  });

  it("shows short cardio durations without rounding them to zero minutes", () => {
    expect(cardioDurationLabel(30)).toBe("30 sec");
    expect(cardioDurationLabel(75)).toBe("1 min 15 sec");
    expect(cardioDurationLabel(600)).toBe("10 min");
  });
});
