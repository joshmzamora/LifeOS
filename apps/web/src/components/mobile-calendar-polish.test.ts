import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile calendar second-pass polish", () => {
  it("mounts the gesture layer with the single canonical stylesheet", () => {
    const page = read("../app/page.tsx");
    expect(read("../app/layout.tsx")).toContain('import "./lifeos.css";');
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

  it("keeps Calendar view switching stable and exposes readable month details", () => {
    const toolbar = read("./week-view-toolbar.tsx");
    const month = read("./week-month-view.tsx");
    const mobile = read("../app/styles/mobile.css");
    expect(toolbar).toContain('role="group" aria-label="Phone calendar view"');
    expect(toolbar).toContain('aria-pressed={calendarScale === "month"}');
    expect(toolbar).toContain('if (calendarScale === "month") onChangeScale("week");');
    expect(month).toContain('className="lifeos-month-selected-day"');
    expect(month).toContain('aria-pressed={selected}');
    expect(mobile).toContain('grid-template-rows: repeat(6, 60px)');
    expect(mobile).toContain('min-height: 52px;');
  });

  it("auto-focuses mobile compare and cleans up the hidden desktop mirror", () => {
    const component = read("./mobile-calendar-gestures.tsx");
    expect(component).toContain("autoScrollMobileCompare");
    expect(component).toContain("data-current");
    expect(component).toContain("closeDesktopCompareMirror");
    expect(component).toContain("Close people picker");
  });

  it("keeps the mobile Next card compact instead of auto-placing grid children", () => {
    const css = read("../app/lifeos.css");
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
