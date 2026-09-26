import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("desktop To Do layout", () => {
  it("uses one readable task document instead of a sparse card grid", () => {
    const css = read("./simple-todo-view.module.css");
    const todo = read("./simple-todo-view.tsx");

    expect(css).toContain("width: 100%;");
    expect(css).toContain("max-width: none;");
    expect(css).toContain("grid-template-columns: minmax(0, 1fr);");
    expect(css).toContain("max-width: 900px;");
    expect(css).not.toContain("grid-template-columns: repeat(3, minmax(360px, 1fr));");
    expect(css).toContain("border-top: 1px solid var(--line);");
    expect(todo).not.toContain('type TodoTab = "tasks" | "roommates"');
    expect(todo).toContain('{(["tasks", "completed", "daily"] as const)');
    expect(todo).toContain("No class work pending");
  });
});
