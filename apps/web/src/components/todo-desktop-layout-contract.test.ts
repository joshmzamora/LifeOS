import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("desktop To Do layout", () => {
  it("restores the desktop class board to a two-column 2x2-style grid", () => {
    const css = read("./simple-todo-view.module.css");
    const todo = read("./simple-todo-view.tsx");
    const persistence = read("../lib/todos/simple-todo-persistence.ts");

    expect(css).toContain("width: 100%;");
    expect(css).toContain("max-width: none;");
    expect(css).toContain("grid-template-columns: repeat(2, minmax(0, 1fr));");
    expect(css).toContain("width: min(650px, 100%);");
    expect(css).toContain("border-radius: 11px;");
    expect(css.slice(css.indexOf("@media (max-width: 700px)"))).toContain("grid-template-columns: minmax(0, 1fr);");
    expect(css).not.toContain("grid-template-columns: repeat(3, minmax(360px, 1fr));");
    expect(css).toContain("border-top: 1px solid var(--line);");
    expect(persistence).toContain('export type TodoTab = "tasks" | "completed" | "daily"');
    expect(persistence).not.toContain('"roommates" |');
    expect(todo).toContain('{(["tasks", "completed", "daily"] as const)');
    expect(todo).toContain("No class work pending");
  });
});
