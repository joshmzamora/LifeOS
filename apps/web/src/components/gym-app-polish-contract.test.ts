import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("Gym app presentation", () => {
  it("isolates the Gym overlay from the LifeOS dock and supports keyboard gym navigation", () => {
    const gym = read("./gym-surface.tsx");
    expect(gym).toContain('data-gym-tab={tab.id}');
    expect(gym).toContain('aria-current={view === tab.id ? "page" : undefined}');
    expect(gym).toContain('onKeyDown={onGymTabKeyDown}');
    expect(gym).toContain('event.key === "ArrowRight"');
    expect(read("./utd-hub.tsx")).toContain("data-utd-active-section={activeTab}");
  });

  it("uses one canonical stylesheet, preserving phone, tablet and desktop layouts", () => {
    const wrapper = read("./embedded-gym-surface.tsx");
    expect(wrapper).toContain("gymAppPolishStyles as appStyles");
    expect(wrapper).toContain("appStyles.gymApp");
  });

  it("has no rest dock, supports set undo, manual backup recovery and readable completion controls", () => {
    const workout = read("./gym-surface.tsx");
    const active = read("./gym-active-workout-view.tsx");
    const history = read("./gym-history-view.tsx");
    const runtime = read("../lib/gym/use-gym-runtime.ts");
    expect(active).not.toContain("restDock");
    expect(active).not.toContain("onRestAdjust");
    expect(workout).toContain("restEndsAt: undefined");
    expect(workout).toContain("restoreDeletedSet");
    expect(history).toContain("Export Gym backup");
    expect(history).toContain("Import backup");
    expect(history).toContain("Completed sets need a valid");
    expect(runtime).not.toContain("notifiedRestEnd");
  });
  it("keeps session validation, cardio inputs, undo, and safe swipe cancellation wired", () => {
    const gym = read("./gym-surface.tsx");
    const active = read("./gym-active-workout-view.tsx");
    const card = read("./gym-active-exercise-card.tsx");
    const history = read("./gym-history-view.tsx");
    const overlay = read("./gym-overlays.tsx");
    const runtime = read("../lib/gym/use-gym-runtime.ts");

    expect(gym).toContain("<ConfirmActionSheet");
    expect(gym).not.toContain("window.confirm");
    expect(gym).toContain("if (completed === 0)");
    expect(gym).toContain('event.type !== "pointercancel"');
    expect(gym).toContain("durationSeconds");
    expect(active).toContain('role="alert"');
    expect(card).toContain("gym-cardio-field");
    expect(card).toContain("gym-cardio-extra");
    expect(history).toContain("Undo finish");
    expect(runtime).toContain('window.addEventListener(PERSONAL_STATE_APPLIED_EVENT');
    expect(runtime).toContain("activeWorkoutId");
    expect(overlay).toContain('event.key === "Escape"');
    expect(runtime).not.toContain("Notification.requestPermission");
  });

  it("uses a single primary workout action with compact theme-aware Gym content", () => {
    const home = read("./gym-home-view.tsx");
    const routines = read("./gym-routines-view.tsx");
    const active = read("./gym-active-workout-view.tsx");
    const history = read("./gym-history-view.tsx");
    const progress = read("./gym-progress-view.tsx");
    expect(home).toContain('className="gym-home-hero"');
    expect(home).toContain('className="gym-home-primary"');
    expect(home).toContain('className="gym-home-overview"');
    expect(home).not.toContain('onViewChange("routines")');
    expect(home).not.toContain('onViewChange("history")');
    expect(home).toContain('onEditRoutine(routine.id)');
    expect(read("./gym-surface.tsx")).toContain('aria-label="Gym navigation"');
    expect(routines).not.toContain("Settings2");
    expect(active).toContain("Finish workout");
    expect(history).toContain("gym-history-editor");
    expect(history).toContain("Undo delete");
    expect(progress).toContain("exerciseStrengthTrend");
    expect(home).toContain('className="gym-home-week-track"');
    expect(home).toContain("trainingDays");
    expect(home).toContain("data-trained={day.trained}");
  });

  it("keeps workout progress, next exercise navigation, and profile-safe resume actions visible", () => {
    const session = read("./gym-active-workout-view.tsx");
    const exercise = read("./gym-active-exercise-card.tsx");
    const home = read("./gym-home-view.tsx");
    const campus = read("./utd-gym-panel.tsx");

    expect(session).toContain('aria-label="Workout progress"');
    expect(session).toContain("gym-session-overview");
    expect(session).toContain("nextExercise.id");
    expect(session).toContain('behavior: "auto"');
    expect(exercise).toContain("gym-session-${exercise.id}");
    expect(exercise).toContain("aria-pressed={set.completed}");
    expect(home).toContain("recommendNextGymRoutine(state)");
    expect(campus).toContain("rcw-active-session");
    expect(campus).toContain('onClick={() => openWorkoutLog()}>Resume');
    expect(campus).toContain('{!activeWorkout && <button type="button" onClick={() => openWorkoutLog(routine.id)}');
    expect(campus).not.toContain('activeWorkout ? "Resume workout" :');
    expect(session).toContain("gym-session-progress-percent");
  });

  it("provides thumb-reachable mobile workout actions and a filtered picker without changing saved workout state", () => {
    const active = read("./gym-active-workout-view.tsx");
    const picker = read("./gym-overlays.tsx");
    const routines = read("./gym-routines-view.tsx");
    expect(active).toContain('className="gym-session-action-dock"');
    expect(active).toContain('className="gym-session-dock-add" onClick={onAddExercise}');
    expect(active).toContain('className="gym-session-dock-finish" onClick={onFinish}');
    expect(picker).toContain("visibleExercises.map");
    expect(picker).toContain("data-gym-dialog-search");
    expect(picker).toContain("data-gym-dialog-initial-focus");
    expect(picker).toContain("prefersTouch");
    expect(picker).not.toContain("autoFocus");
    expect(picker).toContain("Show all groups");
    expect(picker).toContain('aria-pressed={muscleFilter === muscle}');
    expect(routines.indexOf("My routines")).toBeLessThan(routines.indexOf("gym-program-browser"));
  });

  it("lets users open their workouts, drill into an editable plan, and browse Joel independently", () => {
    const home = read("./gym-home-view.tsx");
    const routines = read("./gym-routines-view.tsx");
    const dashboard = read("./gym-dashboard-views.tsx");
    const surface = read("./gym-surface.tsx");
    const history = read("./gym-history-view.tsx");

    expect(home).toContain("onOpenJoelProgram");
    expect(home).toContain("onEditRoutine(routine.id)");
    expect(home).toContain("state.recoveredActiveWorkouts?.map");
    expect(home).toContain("onResumeRecoveredWorkout(draft.id)");
    expect(routines).toContain('aria-label="Workout library"');
    expect(routines).toContain('aria-pressed={panel === "mine"}');
    expect(routines).toContain('aria-pressed={panel === "joel"}');
    expect(routines).toContain("JOEL_PROGRAM.map");
    expect(routines).toContain("onCopyJoelProgram(routine.id)");
    expect(routines).toContain("Changes save automatically");
    expect(routines.split("onEditingRoutineId(routine.id)").length).toBe(2);
    expect(routines.split("onOpenRoutineExercisePicker(editing.id)").length).toBe(2);
    expect(routines).toContain("Changes not saved");
    expect(surface).toContain("recoveredActiveWorkouts: current.recoveredActiveWorkouts?.filter");
    expect(surface).toContain("recoveredActiveWorkouts: current.recoveredActiveWorkouts?.map");
    expect(surface).toContain("Gym changes couldn&apos;t be saved");
    expect(routines).toContain("onUpdateRoutineTarget(editing.id");
    expect(routines).toContain("onRemoveRoutineExercise(editing.id");
    expect(dashboard).toContain("onRoutinePanelChange");
    expect(surface).toContain('setRoutinePanel("mine");');
    expect(history).toContain('className="gym-history-quick-edit"');
    expect(history).toContain("onUpdateHistory({ ...editing");
  });
  it("shows all imported workouts after bulk copy while opening single copies for editing", () => {
    const surface = read("./gym-surface.tsx");
    const routines = read("./gym-routines-view.tsx");
    expect(surface).toContain("const copies = copyGymRoutines(originals);");
    expect(surface).toContain('setRoutinePanel("mine");');
    expect(surface).toContain("setEditingRoutineId(routineId ? copies[0].id : null);");
    expect(routines).toContain('{importNotice && <p className="gym-program-notice" role="status">{importNotice}</p>}');
  });

});
