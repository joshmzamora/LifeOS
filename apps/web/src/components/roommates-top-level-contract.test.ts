import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("Roommates top-level navigation", () => {
  it("uses the dormant standalone Gym route for Roommates while leaving UTD Gym on the legacy surface", () => {
    const navigation = read("./navigation.tsx");
    const shell = read("./lifeos-four-part-shell.tsx");
    const routing = read("../lib/hooks/use-app-navigation.ts");

    expect(navigation).toContain('{ id: "roommates", label: "Roommates", icon: UsersRound }');
    expect(routing).toContain('if (value === "gym") return "roommates";');
    expect(routing).toContain('"roommates", "utd", "more", "settings"');
    expect(shell).toContain('if (props.section === "gym") return <RoommatesView />;');
    expect(shell).toContain('<LegacyLifeOSFourPartShell embedded section="gym" />');
  });

  it("gives Roommates chores and calendar comparison and removes their old launch points", () => {
    const roommates = read("./roommates-view.tsx");
    const globalCss = read("../app/lifeos-ui.css");
    const navCss = read("./navigation-simple.module.css");

    expect(roommates).toContain("Chores");
    expect(roommates).toContain("Compare Calendar");
    expect(roommates).toContain("lifeos:open-calendar-profile-compare");
    expect(globalCss).toContain('[data-calendar-profile-compare-action="true"]');
    expect(globalCss).toContain('aria-label="To do sections"');
    expect(navCss).toContain("grid-template-columns: repeat(5, minmax(0, 1fr)) !important;");
  });
});
