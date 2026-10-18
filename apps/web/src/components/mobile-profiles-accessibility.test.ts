import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile profiles accessibility", () => {
  it("uses the shared title typography across phone, tablet, and desktop", () => {
    const component = read("./mobile-profiles-surface.tsx");
    const css = read("../app/lifeos.css");
    const profilesCss = css.slice(css.indexOf("/* ===== mobile-profiles-surface component"), css.indexOf("/* ===== navigation-simple component"));
    expect(component).toContain('className="lifeos-page-title"');
    expect(component).toContain(">Profiles</h1>");
    expect(css).toContain(".app-shell .lifeos-page-title {");
    expect(profilesCss).not.toContain(".mobile-profiles-surface_header h1 {");
  });

  it("keeps Profiles focused on switching and leaves feed administration in Settings", () => {
    const component = read("./mobile-profiles-surface.tsx");
    const hook = read("../lib/hooks/use-mobile-profiles-surface.ts");
    const settings = read("./settings-view.tsx");
    const css = read("../app/lifeos.css");

    expect(component).not.toContain("Calendar subscriptions");
    expect(component).not.toContain("Copy link");
    expect(hook).not.toContain("requestCalendarFeed(");
    expect(settings).toContain("<CalendarFeedSettings />");
    expect(css).toContain(".mobile-profiles-surface_headerActions button {");
    expect(css).toContain("width: 44px;");
    expect(css).toContain("height: 44px;");
  });
});
