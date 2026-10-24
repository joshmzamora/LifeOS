// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { EXERCISE_LIBRARY } from "@/lib/gym/gym-model";
import { GymExercisePicker } from "./gym-overlays";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

function mountPicker(existingExerciseIds?: string[]) {
  const exercises = EXERCISE_LIBRARY.slice(0, 2);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const onSelect = vi.fn();
  const onClose = vi.fn();
  act(() => root.render(createElement(GymExercisePicker, {
    query: "",
    exercises,
    library: exercises,
    existingExerciseIds,
    onQuery: vi.fn(),
    onClose,
    onSelect,
    onCreate: vi.fn(),
  })));
  const row = (name: string) => {
    const found = [...host.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.querySelector("strong")?.textContent === name);
    if (!found) throw new Error(`Missing exercise row: ${name}`);
    return found;
  };
  return {
    exercises, row, onSelect, onClose,
    cleanup: () => { act(() => root.unmount()); host.remove(); },
  };
}

describe("Gym exercise picker for editable routines", () => {
  it("marks an existing routine exercise as added and prevents a no-op tap from closing the picker", () => {
    const first = EXERCISE_LIBRARY[0];
    const picker = mountPicker([first.id]);
    try {
      const existing = picker.row(first.name);
      expect(existing.disabled).toBe(true);
      expect(existing.getAttribute("aria-label")).toBe(`${first.name} already in workout`);
      expect(existing.textContent).toContain("Added");
      act(() => existing.click());
      expect(picker.onSelect).not.toHaveBeenCalled();
      expect(picker.onClose).not.toHaveBeenCalled();

      const available = picker.row(picker.exercises[1].name);
      expect(available.disabled).toBe(false);
      act(() => available.click());
      expect(picker.onSelect).toHaveBeenCalledExactlyOnceWith(picker.exercises[1]);
    } finally { picker.cleanup(); }
  });

  it("keeps every exercise selectable for active workouts where repeats are allowed", () => {
    const picker = mountPicker();
    try {
      const first = picker.row(picker.exercises[0].name);
      expect(first.disabled).toBe(false);
      expect(first.textContent).not.toContain("Added");
      act(() => first.click());
      expect(picker.onSelect).toHaveBeenCalledExactlyOnceWith(picker.exercises[0]);
    } finally { picker.cleanup(); }
  });
});
