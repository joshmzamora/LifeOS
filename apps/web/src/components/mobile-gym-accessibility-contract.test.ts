import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile Gym accessibility", () => {
  it("keeps the Progress unit switch at the mobile touch-target floor", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain(".gym-surface_unitSwitch button");
    expect(css).toContain("min-height: 44px;");
  });

  it("keeps set-type toggles and cardio logging at the 44px phone target floor", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain(".gym-surface_setNumber { width: 44px; height: 44px; }");
    expect(css).toContain("grid-template-columns: 44px minmax(62px, 1fr)");
    expect(css).toContain("grid-template-columns: 44px minmax(74px, 1fr)");
    expect(css).toContain(".gym-surface_exerciseHeader strong { white-space: normal; overflow-wrap: anywhere; }");
  });

  it("preserves unfinished decimal text while editing workout weights and cardio metrics", () => {
    const card = read("./gym-active-exercise-card.tsx");
    expect(card).toContain('const [draft, setDraft] = useState<string | null>(null)');
    expect(card).toContain('value={draft ?? (value ?? "")}');
    expect(card).toContain('onBlur={() => setDraft(null)}');
    expect(card).toContain('onValueChange(numberFromInput(text))');
    expect(card).toContain('onValueChange={(weight) => onUpdateSet(exercise.id, set.id, { weight })}');
    expect(card).toContain('onValueChange={(minutes) => updateCardio');
    expect(card).toContain('onValueChange={(distanceKm) => updateCardio');
    expect(card).toContain('onValueChange={(inclinePercent) => updateCardio');
  });

  it("keeps active-workout and overlay controls at the 44px phone target floor", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain(".gym-surface_iconButton,\n  .gym-surface_picker > header button,\n  .gym-surface_actionTitle button");
    expect(css).toContain(".gym-surface_finishTop,\n  .gym-surface_sessionMeta button,");
    expect(css).toContain(".gym-surface_sessionTitle input,\n  .gym-surface_setRow input,\n  .gym-surface_previous");
    expect(css).toContain(".gym-surface_routineExercises button {\n    width: 44px;\n    height: 44px;");
    expect(css).toContain(".gym-cardio-field input,\n.gym-cardio-extra input {");
    expect(css).toContain("min-height: 44px;");
  });

  it("uses the most recent pointer position when a fast set swipe ends", () => {
    const gym = read("./gym-surface.tsx");
    expect(gym).toContain("offset: number;");
    expect(gym).toContain("offset: 0,");
    expect(gym).toContain("swipe.offset = offset;");
    expect(gym).toContain("const offset = swipe.offset;");
    expect(gym).not.toContain("const offset = swipeOffsets[swipe.setId] ?? 0;");
    expect(gym).toContain('if (event.type !== "pointercancel")');
  });

  it("does not jump to the next mobile set when Enter fails completion validation", () => {
    const gym = read("./gym-surface.tsx");
    const completion = gym.slice(gym.indexOf("  const completeSet = ("), gym.indexOf("  const addSet ="));
    const keyboard = gym.slice(gym.indexOf("  const onSetInputKey = ("), gym.indexOf("  const openExercisePicker ="));

    expect(completion).toMatch(/Enter reps before completing this set\."\);\s*return false;/);
    expect(completion).toMatch(/Enter a duration for the cardio interval before completing it\."\);\s*return false;/);
    expect(completion).toMatch(/playHaptic\(message \? "celebration" : "success"\);\s*return true;/);
    expect(keyboard).toContain('if (!completeSet(exerciseId, setId, setIndex, "complete")) return;');
    expect(keyboard.indexOf('if (!completeSet(')).toBeLessThan(keyboard.indexOf("const next = exercise?.sets[setIndex + 1];"));
  });

  it("keeps completed sets logged on Enter and swipe Done while preserving the checkmark toggle", () => {
    const gym = read("./gym-surface.tsx");
    const completion = gym.slice(gym.indexOf("  const completeSet = ("), gym.indexOf("  const addSet ="));
    const swipe = gym.slice(gym.indexOf("  const finishSetSwipe = ("), gym.indexOf("  const onSetInputKey = ("));
    const keyboard = gym.slice(gym.indexOf("  const onSetInputKey = ("), gym.indexOf("  const openExercisePicker ="));

    expect(completion).toContain('intent: "toggle" | "complete" = "toggle"');
    expect(completion).toContain('if (action === "unchanged") return true;');
    expect(completion).toContain('if (action === "undo") {');
    expect(swipe).toContain('completeSet(swipe.exerciseId, swipe.setId, swipe.setIndex, "complete")');
    expect(keyboard).toContain('completeSet(exerciseId, setId, setIndex, "complete")');
    expect(gym).toContain('onCompleteSet={completeSet}');
  });

  it("validates completed sets before accepting Done or finishing and does not refill cleared reps", () => {
    const gym = read("./gym-surface.tsx");
    const completion = gym.slice(gym.indexOf("  const completeSet = ("), gym.indexOf("  const addSet ="));
    const finish = gym.slice(gym.indexOf("  const completeWorkout = ("), gym.indexOf("  const undoFinish ="));
    expect(completion.indexOf('!hasRequiredGymSetValues(currentSet, isCardio)'))
      .toBeLessThan(completion.indexOf('if (action === "unchanged") return true;'));
    expect(completion).toContain('const resolvedReps = currentSet.reps;');
    expect(gym).toContain('patchGymSet(set, patch, exerciseIsCardio(exercise))');
    expect(finish).toContain('set.completed && !hasRequiredGymSetValues(set, exerciseIsCardio(exercise))');
  });

  it("lets cardio Enter validate the duration and advance to the next interval", () => {
    const gym = read("./gym-surface.tsx");
    const card = read("./gym-active-exercise-card.tsx");
    const keyboard = gym.slice(gym.indexOf("  const onSetInputKey = ("), gym.indexOf("  const openExercisePicker ="));
    expect(card).toContain('field: "weight" | "reps" | "duration"');
    expect(card).toContain('onKeyDown={(event) => onInputKey(event, exercise.id, set.id, setIndex, "duration", setIndex === exercise.sets.length - 1)}');
    expect(card).toContain('enterKeyHint={setIndex < exercise.sets.length - 1 ? "next" : "done"}');
    expect(keyboard).toContain('field: "weight" | "reps" | "duration"');
    expect(keyboard).toContain('`${next.id}-${field === "duration" ? "duration" : "weight"}`');
  });

});
