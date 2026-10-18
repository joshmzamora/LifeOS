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

  it("is a real modal surface with focus entry, trapping, Escape close, and focus restoration", () => {
    const component = read("./mobile-profiles-surface.tsx");
    expect(component).toContain('role="dialog"');
    expect(component).toContain('aria-modal="true"');
    expect(component).toContain('event.key === "Escape"');
    expect(component).toContain('event.key !== "Tab"');
    expect(component).toContain('preferred.focus({ preventScroll: true })');
    expect(component).toContain('restore.focus({ preventScroll: true })');
    expect(component).toContain("const dialogSurface: HTMLElement = surface;");
  });

  it("uses a full phone takeover and hides dock actions while open", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain(".mobile-profiles-surface_surface {");
    expect(css).toContain("z-index: 320;");
    expect(css).toContain('html[data-lifeos-profiles-view="true"] body .app-shell .mobile-nav-wrap');
    expect(css).toContain('html[data-lifeos-profiles-view="true"] body .app-shell .mobile-quick-add');
  });

  it("keeps Profiles focused on switching and removes retired feed administration code", () => {
    const component = read("./mobile-profiles-surface.tsx");
    const hook = read("../lib/hooks/use-mobile-profiles-surface.ts");
    const settings = read("./settings-view.tsx");
    const classes = read("./lifeos-style-classes.ts");
    const css = read("../app/lifeos.css");

    expect(component).not.toContain("Calendar subscriptions");
    expect(hook).not.toContain("CalendarFeedStatus");
    expect(hook).not.toContain("calendarFeedUrl");
    expect(classes).not.toContain("mobile-profiles-surface_subscription");
    expect(css).not.toContain(".mobile-profiles-surface_subscription");
    expect(settings).toContain("<CalendarFeedSettings />");
    expect(css).toContain(".mobile-profiles-surface_headerActions button {");
    expect(css).toContain("width: 44px;");
    expect(css).toContain("height: 44px;");
  });
});
