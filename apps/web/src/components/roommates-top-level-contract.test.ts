import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("Roommates top-level navigation", () => {
  it("uses a Roommates route while leaving UTD Gym on the campus surface", () => {
    const navigation = read("./navigation.tsx");
    const shell = read("./lifeos-four-part-shell.tsx");
    const routing = read("../lib/hooks/use-app-navigation.ts");
    expect(navigation).toContain('{ id: "roommates", label: "Roommates", icon: UsersRound }');
    expect(routing).toContain('if (value === "gym") return "roommates"');
    expect(shell).toContain('if (props.section === "gym") return <RoommatesView />;');
    expect(shell).toContain('<LegacyLifeOSFourPartShell embedded section="gym" />');
  });

  it("gives Roommates chores and calendar comparison and removes their old launch points", () => {
    const roommates = read("./roommates-view.tsx");
    const chores = read("./chore-board.tsx");
    const todo = read("./simple-todo-view.tsx");
    const navCss = read("./navigation-simple.module.css");
    expect(roommates).toContain("Chores");
    expect(roommates).toContain("Compare Calendar");
    expect(roommates).toContain("lifeos:open-calendar-profile-compare");
    expect(chores).not.toContain("CHORE_SEEDS");
    expect(chores).toContain("Add one above when it becomes real.");
    expect(todo).not.toContain('<ChoreBoard');
    expect(read("../app/lifeos-ui.css")).toContain('[data-calendar-profile-compare-action="true"]');
    expect(read("../app/lifeos-ui.css")).not.toContain('aria-label="To do sections"');
    expect(navCss).toContain("grid-template-columns: repeat(5, minmax(0, 1fr))");
  });
});
