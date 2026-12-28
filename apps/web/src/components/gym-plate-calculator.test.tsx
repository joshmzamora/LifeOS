// @vitest-environment jsdom
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { GymExercisePicker, GymPlateCalculator } from "./gym-overlays";
import { EXERCISE_LIBRARY } from "@/lib/gym/gym-model";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

function mountPlateCalculator(unit: "lb" | "kg" = "lb") {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const onUse = vi.fn();
  act(() => root.render(createElement(GymPlateCalculator, {
    initialTarget: unit === "kg" ? 60 : 135,
    unit, onClose: vi.fn(), onUse,
  })));
  const input = (label: string) => {
    const element = [...host.querySelectorAll("label")].find((node) => node.textContent === label);
    const found = element?.querySelector("input");
    if (!found) throw new Error(`Missing plate calculator input: ${label}`);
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
    host, input, type, onUse,
    tap: (name: string) => {
      const button = [...host.querySelectorAll("button")].find(item => (item.getAttribute("aria-label") ?? item.textContent) === name);
      if (!button) throw new Error("Missing plate button " + name);
      act(() => button.click());
    },
    cleanup: () => { act(() => root.unmount()); host.remove(); },
  };
}

describe("Gym plate calculator mobile decimal entry", () => {
  it("keeps the chosen pairs and removes one at a time", () => {
    const view = mountPlateCalculator();
    try {
      view.tap("Clear plates");
      expect(view.input("Total").value).toBe("45");
      view.tap("Add 25 lb per side");
      view.tap("Add 25 lb per side");
      expect(view.input("Total").value).toBe("145");
      expect(view.host.textContent).toContain("2 × 25");
      view.tap("Remove one 25 lb plate per side");
      expect(view.input("Total").value).toBe("95");
      view.type(view.input("Total"), "145");
      expect(view.host.textContent).toContain("1 × 45");
      expect(view.onUse).not.toHaveBeenCalled();
      view.tap("Use 145 lb");
      expect(view.onUse).toHaveBeenCalledExactlyOnceWith(145);
    } finally { view.cleanup(); }
  });

  it("loads fractional kilogram pairs, suggests both neighbors and rejects totals below the bar", () => {
    const view = mountPlateCalculator("kg");
    try {
      const total = view.input("Total");
      view.tap("Add 1.25 kg per side");
      expect(total.value).toBe("62.5");
      view.type(total, "63");
      expect(view.host.textContent).toContain("62.5 kg total");
      view.tap("65 kg");
      expect(total.value).toBe("65");
      view.type(total, "63");
      view.tap("62.5 kg");
      expect(total.value).toBe("62.5");
      view.type(view.input("Bar"), "70");
      expect(view.host.querySelector("button:disabled")?.textContent).toBe("Use 62.5 kg");
      view.tap("70 kg");
      expect(total.value).toBe("70");
      expect(view.host.textContent).toContain("Empty bar");
    } finally { view.cleanup(); }
  });

  it("keeps partial decimal text while updating the total and bar values", () => {
    const view = mountPlateCalculator();
    try {
      const total = view.input("Total");
      act(() => total.focus());
      view.type(total, "2.");
      expect(total.value).toBe("2.");
      view.type(total, "2.5");
      expect(total.value).toBe("2.5");
      act(() => total.blur());
      expect(total.value).toBe("2.5");

      const bar = view.input("Bar");
      act(() => bar.focus());
      view.type(bar, "0.");
      expect(bar.value).toBe("0.");
      view.type(bar, "0.5");
      expect(bar.value).toBe("0.5");
      act(() => bar.blur());
      expect(bar.value).toBe("0.5");
      expect(view.host.textContent).toContain("Use 2.5 lb");
    } finally { view.cleanup(); }
  });

  it("keeps an empty edit visible and supports the mobile Done key", () => {
    const view = mountPlateCalculator();
    try {
      const total = view.input("Total");
      act(() => total.focus());
      view.type(total, "");
      expect(total.value).toBe("");
      view.type(total, "0.");
      expect(total.value).toBe("0.");
      act(() => total.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
      expect(total.value).toBe("0");
      expect(document.activeElement).not.toBe(total);
    } finally { view.cleanup(); }
  });
});

function checkTouchBackdropDismissal(render: (onClose: () => void) => ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const onClose = vi.fn();
  try {
    act(() => root.render(render(onClose)));
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]');
    const backdrop = dialog?.parentElement;
    if (!dialog || !backdrop) throw new Error("Missing Gym overlay backdrop");

    // A finger starting inside the sheet must not dismiss the dialog.
    act(() => dialog.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(onClose).not.toHaveBeenCalled();

    // Touch and mouse pointers both dismiss only on the backdrop itself.
    act(() => backdrop.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(onClose).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
    host.remove();
  }
}

describe("Gym overlays on touch devices", () => {
  it("dismisses the exercise picker with a backdrop tap", () => {
    checkTouchBackdropDismissal((onClose) => createElement(GymExercisePicker, {
      query: "", exercises: [], library: [],
      onQuery: vi.fn(), onClose, onSelect: vi.fn(), onCreate: vi.fn(),
    }));
  });

  it("dismisses the plate calculator with a backdrop tap", () => {
    checkTouchBackdropDismissal((onClose) => createElement(GymPlateCalculator, {
      initialTarget: 135, unit: "lb", onClose, onUse: vi.fn(),
    }));
  });
});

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
