import { describe, expect, it } from "vitest";
import { defaultGymStateForProfile, mergeGymStates, type ActiveGymWorkout, type GymSet, type GymState } from "./gym-model";
import { finishLog, recordFinishedWorkout } from "./gym-surface-helpers";

const set = (id: string, completed: boolean): GymSet => ({ id, weight: 135, reps: 5, rpe: null, completed });
const workout = (done: number, id = "w1"): ActiveGymWorkout => ({
  id, name: "Push", startedAt: "2026-11-02T15:00:00.000Z", notes: "", restSeconds: 90,
  exercises: [{ id: "bench", exerciseId: "bench-press", name: "Bench Press", notes: "",
    sets: [0, 1, 2].map((index) => set(`set-${index}`, index < done)) }],
});
const state = (patch: Partial<GymState>): GymState => ({ ...defaultGymStateForProfile("josh"), ...patch });

/** No merge may hand back a session that can never be finished. */
function expectFinishable(merged: GymState) {
  for (const open of [merged.activeWorkout, ...(merged.recoveredActiveWorkouts ?? [])]) {
    if (!open) continue;
    const resumed = { ...merged, activeWorkout: open };
    expect(recordFinishedWorkout(resumed, finishLog(open)).activeWorkout).toBeNull();
  }
}

describe("merging a workout finished on one device and still open on another", () => {
  it.each([
    ["the phone finished it", state({ activeWorkout: workout(1) }), state({ history: [finishLog(workout(3))] })],
    ["the cloud finished it", state({ history: [finishLog(workout(3))] }), state({ activeWorkout: workout(1) })],
    ["it was resumed from a recovery draft", state({ recoveredActiveWorkouts: [workout(1)] }), state({ history: [finishLog(workout(3))] })],
  ])("closes the stale copy when %s", (_name, remote, device) => {
    const merged = mergeGymStates(remote, device);
    expect(merged.history.map((log) => log.id)).toEqual(["w1"]);
    expect(merged.activeWorkout).toBeNull();
    expect(merged.recoveredActiveWorkouts ?? []).toEqual([]);
  });

  it("keeps sets the finished copy never saw as a draft that can still be finished", () => {
    const merged = mergeGymStates(state({ history: [finishLog(workout(1))] }), state({ activeWorkout: workout(3) }));
    expect(merged.activeWorkout).toBeNull();
    expect(merged.recoveredActiveWorkouts).toHaveLength(1);
    expect(merged.recoveredActiveWorkouts![0].exercises[0].sets.filter((item) => item.completed)).toHaveLength(3);
    expectFinishable(merged);
    expect(mergeGymStates(merged, state({ activeWorkout: workout(3) })).recoveredActiveWorkouts).toHaveLength(1);
  });

  it("does not list a resumed draft again next to its active session", () => {
    const merged = mergeGymStates(state({ recoveredActiveWorkouts: [workout(1)] }), state({ activeWorkout: workout(2) }));
    expect(merged.activeWorkout).toEqual(workout(2));
    expect(merged.recoveredActiveWorkouts ?? []).toEqual([]);
  });

  it("still opens another unfinished session when the cloud's one is already logged", () => {
    const merged = mergeGymStates(
      state({ activeWorkout: workout(1) }),
      state({ history: [finishLog(workout(3))], activeWorkout: workout(1, "w2") }),
    );
    expect(merged.activeWorkout?.id).toBe("w2");
    expectFinishable(merged);
  });
});
