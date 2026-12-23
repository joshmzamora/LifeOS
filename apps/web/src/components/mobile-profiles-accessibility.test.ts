import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile profiles accessibility", () => {
  it("opens as the shared sheet on phone, tablet, and desktop", () => {
    const component = read("./mobile-profiles-surface.tsx");
    expect(component).toContain('className="sheet-backdrop"');
    expect(component).toContain('aria-label={asking || choosing ? "Who are you?" : "Profiles"}');
  });

  it("is a real modal surface with focus entry, trapping, Escape close, and focus restoration", () => {
    const component = read("./mobile-profiles-surface.tsx");
    expect(component).toContain('role="dialog"');
    expect(component).toContain('aria-modal="true"');
    expect(component).toContain('event.key === "Escape"');
    expect(component).toContain('event.key !== "Tab"');
    expect(component).toContain('dialogSurface.focus({ preventScroll: true })');
    expect(component).toContain('restore.focus({ preventScroll: true })');
    expect(component).toContain("const dialogSurface: HTMLElement = surface;");
  });

  it("keeps Profiles focused on switching and removes retired feed administration code", () => {
    const component = read("./mobile-profiles-surface.tsx");
    const hook = read("../lib/hooks/use-mobile-profiles-surface.ts");
    const settings = read("./settings-view.tsx");
    const classes = read("./lifeos-style-classes.ts");

    expect(component).not.toContain("Calendar subscriptions");
    expect(hook).not.toContain("CalendarFeedStatus");
    expect(hook).not.toContain("calendarFeedUrl");
    expect(classes).not.toContain("mobile-profiles-surface_subscription");
    expect(settings).toContain("<CalendarFeedSettings />");
  });
});
