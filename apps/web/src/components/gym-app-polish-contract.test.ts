import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("Gym app presentation", () => {
  it("isolates the Gym overlay from the LifeOS dock and supports keyboard gym navigation", () => {
    const gym = read("./gym-surface.tsx");
    const css = read("../app/lifeos.css");
    expect(gym).toContain('data-gym-tab={tab.id}');
    expect(gym).toContain('aria-current={view === tab.id ? "page" : undefined}');
    expect(gym).toContain('onKeyDown={onGymTabKeyDown}');
    expect(gym).toContain('event.key === "ArrowRight"');
    expect(css).toContain(".app-shell:has(.gym-surface_shell) .mobile-nav-wrap");
    expect(css).toContain(".app-shell:has(.gym-surface_shell) .mobile-quick-add");
    expect(css).toContain("background: var(--lifeos-nav-fill,");
    expect(css).toContain("color: var(--ink-soft); cursor: pointer;");
  });

  it("uses one canonical stylesheet, preserving phone, tablet and desktop layouts", () => {
    const wrapper = read("./embedded-gym-surface.tsx");
    const css = read("../app/lifeos.css");
    expect(wrapper).toContain("gymAppPolishStyles as appStyles");
    expect(wrapper).toContain("appStyles.gymApp");
    expect(css).toContain("/* ===== gym-app-polish component layout and states ===== */");
    expect(css).toContain("@media (max-width: 720px)");
    expect(css).toContain("@media (min-width: 721px) and (max-width: 899px)");
    expect(css).toContain("@media (min-width: 900px)");
    expect(css).toContain('nav[aria-label="Gym navigation"]');
    expect(css).toContain('section[aria-label="Active workout"]');
    expect(css).toContain("grid-template-columns: minmax(0, 1.35fr) minmax(300px, .65fr);");
    expect(css).toContain('gym-surface_swipeHint');
    expect(css).toContain("env(safe-area-inset-bottom)");
  });

  it("does not force light cards or hard-coded dark navigation in light mode", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain("--gym-surface: var(--lifeos-panel-raised);");
    expect(css).toContain("background: color-mix(in srgb, var(--surface) 94%, transparent);");
    expect(css).toContain("font-family: var(--sans);");
    expect(css).not.toContain("--gym-surface: rgba(255, 255, 255, .96);");
  });
  it("keeps session validation, cardio inputs, undo, and safe swipe cancellation wired", () => {
    const gym = read("./gym-surface.tsx");
    const active = read("./gym-active-workout-view.tsx");
    const card = read("./gym-active-exercise-card.tsx");
    const history = read("./gym-history-view.tsx");
    const overlay = read("./gym-overlays.tsx");
    const runtime = read("../lib/gym/use-gym-runtime.ts");
    const css = read("../app/lifeos.css");

    expect(gym).toContain("Finish with");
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
    expect(css).toContain(".gym-surface_setRow.gym-cardio-set-row");
    expect(css).toContain("background: var(--surface); transition: transform");
    expect(runtime).not.toContain("Notification.requestPermission");
  });

  it("keeps workout progress, next exercise navigation, and profile-safe resume actions visible", () => {
    const session = read("./gym-active-workout-view.tsx");
    const exercise = read("./gym-active-exercise-card.tsx");
    const home = read("./gym-home-view.tsx");
    const campus = read("./utd-gym-panel.tsx");
    const css = read("../app/lifeos.css");

    expect(session).toContain('aria-label="Workout progress"');
    expect(session).toContain("gym-session-overview");
    expect(session).toContain("nextExercise.id");
    expect(session).toContain('behavior: "auto"');
    expect(exercise).toContain("gym-session-${exercise.id}");
    expect(exercise).toContain("aria-pressed={set.completed}");
    expect(home).toContain("recommendNextGymRoutine(state)");
    expect(campus).toContain("rcw-active-session");
    expect(campus).toContain('"Resume workout"');
    expect(css).toContain(".gym-session-overview progress");
    expect(css).toContain(".gym-surface_completeSet { width: 44px; height: 44px; }");
    expect(css).toContain("grid-template-columns: repeat(2, minmax(0, 1fr));");
  });

});
