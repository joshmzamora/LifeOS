import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

// Contracts follow the current feature owners after component extraction.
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

describe("Roommates navigation via More", () => {

  it("gives Roommates chores and calendar comparison and removes their old launch points", () => {
    const roommates = read("./roommates-view.tsx");
    const chores = readChoreBoardSource();
    const todo = readSimpleTodoViewSource();
    expect(roommates).toContain("Chores");
    expect(roommates).not.toContain("Compare Calendar");
    expect(roommates).not.toContain("lifeos:open-calendar-profile-compare");
    expect(chores).not.toContain("CHORE_SEEDS");
    expect(todo).not.toContain('<ChoreBoard');
    expect(roommates).not.toContain("compareHost");
    expect(roommates).not.toContain("data-calendar-profile-compare-action");
    expect(roommates).not.toContain('aria-label="To do sections"');
  });
});
