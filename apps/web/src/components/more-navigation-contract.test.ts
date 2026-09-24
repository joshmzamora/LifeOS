import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("More navigation contract", () => {
  it("keeps daily destinations primary and campus utilities in More", () => {
    const navigation = read("./unified-mobile-navigation.tsx");
    const desktopMore = read("../app/apps-navigation-responsive.css");

    expect(navigation).toContain('<span>Profiles</span>');
    expect(navigation).toContain('<span>Notes</span>');
    expect(navigation).toContain('<span>Settings</span>');
    expect(navigation).toContain('{ id: "today", label: "Today"');
    expect(navigation).toContain('{ id: "todo", label: "To Do"');
    expect(navigation).toContain('{ id: "roommates", label: "Roommates"');
    expect(navigation).toContain('<span>UTD</span>');
    expect(navigation).toContain('<span>Upcoming events</span>');

    expect(desktopMore).toContain('nav[aria-label="LifeOS destinations"] > button {');
    expect(desktopMore).not.toContain("button:nth-of-type(-n + 3)");
    expect(desktopMore).not.toContain("button:nth-of-type(n + 4)");
  });
});
