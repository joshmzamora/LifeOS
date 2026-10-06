import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("iPhone layout contract", () => {
  it("keeps native sheet gestures in typed client code instead of an inline layout script", () => {
    const layout = read("../app/layout.tsx");
    const gestures = read("./native-sheet-gestures.tsx");

    expect(layout).toContain("<NativeSheetGestures />");
    expect(layout).not.toContain("lifeos-native-sheet-gestures");
    expect(layout).not.toContain("__lifeosNativeSheetGestures");
    expect(gestures).toContain('document.addEventListener("pointerdown", onPointerDown');
    expect(gestures).toContain('document.removeEventListener("pointerdown", onPointerDown');
  });

  it("keeps the item editor above the dock and bound to the viewport", () => {
    const css = read("../app/mobile-first.css");
    expect(css).toContain(".app-shell > .sheet-backdrop {");
    expect(css).toContain("position: fixed;");
    expect(css).toContain(".app-shell:has(> .sheet-backdrop) .mobile-nav-wrap");
    expect(css).toContain(".app-shell > .sheet-backdrop > .add-sheet {");
    expect(css).toContain("overflow-y: auto;");
  });

  it("exposes all roommate filters", () => {
    const css = read("../app/mobile-first.css");
    expect(css).toContain('nav[aria-label="Filter chores by roommate"]');
    expect(css).toContain("flex-wrap: wrap;");
  });

  it("keeps icon-only Daily actions named for assistive technology", () => {
    const tracker = read("./tracker-dashboard-v2.tsx");
    expect(tracker).toContain('aria-label="Reset today"');
    expect(tracker).toContain('aria-label="Add tracker"');
  });

  it("does not let To Do task-check styles enlarge tracker setup indicators", () => {
    const css = read("./simple-todo-view.module.css");
    expect(css).toContain('button[data-lifeos-task-toggle="true"]');
    expect(css).not.toContain('[class*="check"]');
  });
});
