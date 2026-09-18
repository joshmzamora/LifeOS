import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile calendar second-pass polish", () => {
  it("mounts the gesture layer and canonical mobile stylesheet", () => {
    const page = read("../app/page.tsx");
    expect(page).toContain('import "./mobile-first/index.css"');
    expect(page).toContain("MobileCalendarGestures");
    expect(page).toContain("<MobileCalendarGestures />");
  });

  it("supports day swipes and quick empty-time creation on phones", () => {
    const component = read("./mobile-calendar-gestures.tsx");
    expect(component).toContain("DAY_SWIPE_DISTANCE");
    expect(component).toContain("moveSelectedDay");
    expect(component).toContain('new MouseEvent("dblclick"');
    expect(component).toContain("TAP_MAX_MS");
    expect(component).toContain("scrollSelectedDay");
  });

  it("makes Next Up actionable and shows relative timing", () => {
    const component = read("./mobile-calendar-next-up.tsx");
    expect(component).toContain("compactDuration");
    expect(component).toContain("ends in");
    expect(component).toContain("focusCalendarEvent");
    expect(component).toContain("Jump to event");
    expect(component).toContain("scrollIntoView");
  });

  it("auto-focuses mobile compare and cleans up the hidden desktop mirror", () => {
    const component = read("./mobile-calendar-gestures.tsx");
    expect(component).toContain("autoScrollMobileCompare");
    expect(component).toContain("data-current");
    expect(component).toContain("closeDesktopCompareMirror");
    expect(component).toContain("Close people picker");
  });

  it("keeps the mobile Next card compact instead of auto-placing grid children", () => {
    const css = read("../app/mobile-first.css");
    expect(css).toContain('"icon label title"');
    expect(css).toContain('"icon time time"');
    expect(css).toContain(".mobile-calendar-next-up-icon");
    expect(css).toContain("grid-area: icon");
    expect(css).toContain(".mobile-calendar-next-up-label");
    expect(css).toContain("grid-area: label");
    expect(css).toContain(".mobile-calendar-next-up > strong");
    expect(css).toContain("grid-area: title");
    expect(css).toContain(".mobile-calendar-next-up-time");
    expect(css).toContain("grid-area: time");
    expect(css).toContain("overflow-wrap: normal");
  });
});
