import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("More navigation contract", () => {
  it("keeps Gym and UTD primary while preserving secondary destinations in More", () => {
    const navigation = read("./unified-mobile-navigation.tsx");
    const desktopMore = read("../app/apps-navigation-responsive.css");

    expect(navigation).toContain('<span>Profiles</span>');
    expect(navigation).toContain('<span>Notes</span>');
    expect(navigation).toContain('<span>Settings</span>');
    expect(navigation).toContain('{ id: "gym", label: "Gym"');
    expect(navigation).toContain('{ id: "utd", label: "UTD"');

    expect(desktopMore).toContain('nav[aria-label="LifeOS destinations"] > button {');
    expect(desktopMore).not.toContain("button:nth-of-type(-n + 3)");
    expect(desktopMore).not.toContain("button:nth-of-type(n + 4)");
  });
});
