import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

// Contracts follow the current feature owners after component extraction.
function readLifeosAppSource(): string {
  return [
    "./lifeos-app.tsx",
    "./lifeos-workspace-views.tsx",
    "./lifeos-navigation-shell.tsx",
    "./lifeos-more-view.tsx",
    "../lib/hooks/use-app-navigation.ts",
  ].map(read).join("\n");
}

describe("More navigation contract", () => {
  it("keeps four primary destinations and Roommates within More", () => {
    const app = readLifeosAppSource();
    const navigation = read("./navigation.tsx");
    const desktop = read("../app/lifeos.css");

    expect(navigation).toContain('{ id: "upcoming", label: "Upcoming"');
    expect(navigation).toContain('{ id: "todo", label: "To Do"');
    expect(navigation).not.toContain('{ id: "roommates", label: "Roommates"');
    expect(navigation).toContain('{ id: "utd", label: "Dining"');
    expect(navigation).toContain('{ id: "more", label: "More"');
    expect(navigation).not.toContain('{ id: "today", label: "Today"');

    expect(app).toContain("<strong>Profiles</strong>");
    expect(app).toContain("<strong>Gym</strong>");
    expect(app).toContain("<strong>Campus hours</strong>");
    expect(app).toContain('onOpenUtd={onOpenUtd}');
    expect(app).toContain("<strong>Roommates</strong>");
    expect(app).toContain('const onOpenRoommates = useCallback(() => onChangeView("roommates"), [onChangeView]);');
    expect(app).toContain("onRoommates={onOpenRoommates}");
    expect(app).not.toContain("<strong>Upcoming events</strong>");
    expect(app).not.toContain('<CalendarKindSwitcher activeView={activeView} onChangeView={onChangeView} />');
    const calendarSwitcher = read("./calendar-kind-switcher.tsx");
    expect(calendarSwitcher).toContain('onClick={() => onChangeView("upcoming")}');
    expect(app).toContain("<strong>Settings</strong>");
    expect(app).not.toContain("<strong>Notes</strong>");
    expect(app).toContain('new Event("lifeos:open-profiles")');
    expect(app).toContain('onChangeView("settings")');

    expect(desktop).toContain('.navigation-simple_item[data-view="more"]');
    expect(desktop).toContain("margin-top: 0;");
  });
  it("keeps More destination press and chevron feedback subtle and content-only", () => {
    const css = read("../app/lifeos.css");
    const start = css.indexOf("/* More destination feedback stays inside the content list, never primary navigation. */");
    const end = css.indexOf("body .add-sheet {", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const motion = css.slice(start, end);

    expect(motion).toContain("body .workspace .unified-more-list > button:active");
    expect(motion).toContain("background-color: color-mix(in srgb, var(--ink) 6%, var(--surface)) !important;");
    expect(motion).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(motion).toContain("@media (prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine)");
    expect(motion).toContain("transition: transform 120ms ease-out;");
    expect(motion).toContain("transform: translateX(2px);");
    expect(motion).not.toMatch(/mobile-nav|navigation-simple|sidebar|bottomTabs|bottom-tabs/);
    expect(motion).not.toMatch(/(?:width|height|margin|padding|position):/);
    expect(read("./lifeos-more-view.tsx")).toContain('className="unified-more-list"');
  });

});
