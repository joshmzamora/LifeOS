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

    expect(navigation).toContain('{ id: "week", label: "Calendar"');
    expect(navigation).toContain('{ id: "todo", label: "To Do"');
    expect(navigation).not.toContain('{ id: "roommates", label: "Roommates"');
    expect(navigation).toContain('{ id: "utd", label: "UTD"');
    expect(navigation).toContain('{ id: "more", label: "More"');
    expect(navigation).not.toContain('{ id: "today", label: "Today"');

    expect(app).toContain("<strong>Profiles</strong>");
    expect(app).toContain("<strong>Roommates</strong>");
    expect(app).toContain('onRoommates={() => onChangeView("roommates")}');
    expect(app).not.toContain("<strong>Upcoming events</strong>");
    expect(app).toContain('<CalendarKindSwitcher activeView={activeView} onChangeView={onChangeView} />');
    const calendarSwitcher = read("./calendar-kind-switcher.tsx");
    expect(calendarSwitcher).toContain('onClick={() => onChangeView("upcoming")}');
    expect(app).toContain("<strong>Settings</strong>");
    expect(app).not.toContain("<strong>Notes</strong>");
    expect(app).toContain('new Event("lifeos:open-profiles")');
    expect(app).toContain('onChangeView("settings")');

    expect(desktop).toContain('.navigation-simple_item[data-view="more"]');
    expect(desktop).toContain("margin-top: 0;");
  });
});
