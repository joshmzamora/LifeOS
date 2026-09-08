import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile calendar second-pass polish", () => {
  it("mounts the gesture layer and polish stylesheet", () => {
    const page = read("../app/page.tsx");
    expect(page).toContain('import "./mobile-calendar-polish.css"');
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

  it("keeps mobile compare free-time controls at the touch target floor", () => {
    const css = read("../app/mobile-calendar-polish.css");
    expect(css).toContain('[class*="freeChips"] button');
    expect(css).toContain("min-height: 44px");
    expect(css).toContain("touch-action: pan-y");
    expect(css).toContain('button[data-mobile-calendar-focus="true"]');
  });
});
