import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("More navigation contract", () => {
  it("keeps five primary destinations and current secondary destinations in More", () => {
    const app = read("./lifeos-app.tsx");
    const navigation = read("./navigation.tsx");
    const desktop = read("./navigation-simple.module.css");

    expect(navigation).toContain('{ id: "week", label: "Calendar"');
    expect(navigation).toContain('{ id: "todo", label: "To Do"');
    expect(navigation).toContain('{ id: "roommates", label: "Roommates"');
    expect(navigation).toContain('{ id: "utd", label: "UTD"');
    expect(navigation).toContain('{ id: "more", label: "More"');
    expect(navigation).not.toContain('{ id: "today", label: "Today"');

    expect(app).toContain("<strong>Profiles</strong>");
    expect(app).toContain("<strong>Upcoming events</strong>");
    expect(app).toContain("<strong>Settings</strong>");
    expect(app).not.toContain("<strong>Notes</strong>");
    expect(app).toContain('new Event("lifeos:open-profiles")');
    expect(app).toContain('changeActiveView("upcoming")');
    expect(app).toContain('changeActiveView("settings")');

    expect(desktop).toContain('.item[data-view="more"]');
    expect(desktop).toContain("margin-top: 0;");
  });
});
