import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("desktop To Do layout", () => {
  it("keeps populated classes in a responsive grid with a single add bar", () => {
    const css = read("./simple-todo-view.module.css");
    const todo = read("./simple-todo-view.tsx");
    const persistence = read("../lib/todos/simple-todo-persistence.ts");

    expect(css).toContain("width: 100%;");
    expect(css).toContain("max-width: none;");
    expect(css).toContain("grid-template-columns: repeat(2, minmax(0, 1fr));");
    expect(css).toContain("width: min(650px, 100%);");
    expect(css).toContain("grid-template-columns: minmax(90px, 140px) minmax(0, 1fr) auto;");
    expect(css.slice(css.indexOf("@media (max-width: 700px)"))).toContain("grid-template-columns: minmax(0, 1fr);");
    expect(css).not.toContain("grid-template-columns: repeat(3, minmax(360px, 1fr));");
    expect(css).toContain("border-top: 1px solid var(--line);");
    expect(persistence).toContain('export type TodoTab = "tasks" | "completed" | "daily"');
    expect(todo).toContain('{(["tasks", "completed", "daily"] as const)');
    expect(todo).not.toContain("No class work pending");
    expect(todo.match(/<TodoTaskComposer/g)).toHaveLength(1);
  });
});
