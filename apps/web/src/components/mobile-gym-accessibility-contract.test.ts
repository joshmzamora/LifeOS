import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile Gym accessibility", () => {
  it("validates completed sets before accepting them or finishing, and does not refill cleared reps", () => {
    const gym = read("./gym-surface.tsx");
    const completion = gym.slice(gym.indexOf("  const completeSet = ("), gym.indexOf("  const addSet ="));
    const finish = gym.slice(gym.indexOf("  const completeWorkout = ("), gym.indexOf("  const undoFinish ="));
    expect(completion).toMatch(/Enter reps before completing this set\."\);\s*return false;/);
    expect(completion).toMatch(/Enter a duration for the cardio interval before completing it\."\);\s*return false;/);
    expect(completion).toContain("const resolvedReps = currentSet.reps;");
    expect(gym).toContain("patchGymSet(set, patch, exerciseIsCardio(exercise))");
    expect(finish).toContain("set.completed && !hasRequiredGymSetValues(set, exerciseIsCardio(exercise))");
  });
});
