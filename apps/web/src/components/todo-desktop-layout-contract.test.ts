import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("document To Do layout", () => {
  it("uses one reading column and one shared add bar without dashboard filters", () => {
    const css = read("../app/lifeos.css");
    const todo = read("./simple-todo-view.tsx");
    const document = read("./simple-todo-task-document.tsx");
    const section = css.slice(css.indexOf("/* ===== simple-todo-view component"), css.indexOf(".simple-todo-view_taskActions {"));
    expect(section).toContain("width: min(760px, 100%);");
    expect(section).toContain(".simple-todo-view_tasksDocument { display: flex; flex-direction: column;");
    expect(section).not.toContain("repeat(2, minmax(0, 1fr))");
    expect(document).not.toContain("styles.academicDocument");
    expect(todo).not.toContain("todo-focus-filters");
    expect(todo).not.toContain('role="tablist"');
    expect(todo).toContain("<details className={`${styles.document} ${styles.completedDocument}`}>");
    expect(todo.match(/<TodoTaskComposer/g)).toHaveLength(1);
  });
});
