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
  });
  it("keeps More destination press and chevron feedback subtle and content-only", () => {
    expect(read("./lifeos-more-view.tsx")).toContain('className="unified-more-list"');
  });

});
