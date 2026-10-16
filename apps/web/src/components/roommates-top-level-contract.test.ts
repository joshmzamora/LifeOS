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

function readChoreBoardSource(): string {
  return [
    "./chore-board.tsx",
    "./chore-sections.tsx",
  ].map(read).join("\n");
}

function readSimpleTodoViewSource(): string {
  return [
    "./simple-todo-view.tsx",
    "./simple-todo-task-list.tsx",
  ].map(read).join("\n");
}

describe("Roommates top-level navigation", () => {
  it("uses a Roommates route while leaving UTD Gym on the campus surface", () => {
    const navigation = read("./navigation.tsx");
    const shell = read("./utd-hub.tsx");
    const routing = read("../lib/hooks/use-app-navigation.ts");
    expect(navigation).toContain('{ id: "roommates", label: "Roommates", icon: UsersRound }');
    expect(routing).toContain('if (value === "gym") return "roommates"');
    expect(readLifeosAppSource()).toContain("<RoommatesView />");
    expect(shell).toContain('<UtdCampusPanel part="gym" />');
  });

  it("gives Roommates chores and calendar comparison and removes their old launch points", () => {
    const roommates = read("./roommates-view.tsx");
    const chores = readChoreBoardSource();
    const todo = readSimpleTodoViewSource();
    const navCss = read("../app/lifeos.css");
    expect(roommates).toContain("Chores");
    expect(roommates).toContain("Compare Calendar");
    expect(roommates).toContain("lifeos:open-calendar-profile-compare");
    expect(chores).not.toContain("CHORE_SEEDS");
    expect(chores).toContain("Add one above when it becomes real.");
    expect(todo).not.toContain('<ChoreBoard');
    expect(roommates).not.toContain("compareHost");
    expect(roommates).not.toContain("data-calendar-profile-compare-action");
    expect(roommates).not.toContain('aria-label="To do sections"');
    expect(navCss).toContain("grid-template-columns: repeat(5, minmax(0, 1fr))");
  });
});
