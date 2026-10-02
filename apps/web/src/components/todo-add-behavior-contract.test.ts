import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("To Do add behavior", () => {
  it("uses one task model for academic, personal, and daily lists", () => {
    const page = read("../app/page.tsx");
    const app = read("./lifeos-app.tsx");
    const simpleTodo = read("./simple-todo-view.tsx");

    expect(page).not.toContain("TodoAddKindPickerBridge");
    expect(page).not.toContain("todo-add-kind-picker-bridge");
    expect(app).toContain("<SimpleTodoView");
    expect(app).toContain("tasks={store.data.tasks}");
    expect(simpleTodo).toContain('type TodoTab = "tasks" | "completed" | "daily"');
    expect(simpleTodo).not.toContain('<ChoreBoard');
    expect(simpleTodo).toContain("loadAcademicWorkspace(profileLocalStorage()).courses.map");
    expect(simpleTodo).toContain("onCreateTask({");
    expect(simpleTodo).toContain("Legacy To Do ID:");
    expect(simpleTodo).toContain("<TrackerDashboardV2 embedded compact");
    expect(simpleTodo).toContain('item === "tasks" ? "Tasks"');
    expect(simpleTodo).toContain('item === "completed" ? "Completed"');
    expect(simpleTodo).toContain(': "Track"');
    expect(simpleTodo).toContain("onClick={onAddDetailed}");
    expect(simpleTodo).toContain("visibleCourses.map");
    expect(simpleTodo).toContain("No class work pending");
    expect(simpleTodo).toContain("completedTasks.map(task => renderTask(task))");
    expect(simpleTodo).toContain('window.addEventListener("keydown", handleUndoDelete, true)');
    expect(simpleTodo).toContain('mutate("create", crypto.randomUUID(), task)');
    expect(simpleTodo).toContain('event.key === "ArrowDown" || event.key === "ArrowRight"');
    expect(simpleTodo).toContain('draggable={Boolean(list) && !task.completed');
    expect(simpleTodo).toContain('data-completing={completingIds.has(task.id)}');
    expect(simpleTodo).toContain('className={styles.deleteTask}');
    expect(simpleTodo).toContain('aria-label={`Delete ${task.title}`}');
    expect(simpleTodo).toContain('className={styles.headingAdd}');
    expect(simpleTodo).toContain('className={styles.addClassInline}');
    expect(simpleTodo).toContain('function removeCustomClass');
    expect(simpleTodo).toContain('event.key === "Escape"');
    expect(simpleTodo).toContain('focusComposer(activeCourseId ?? "personal")');
    expect(simpleTodo).toContain('const targetKey = activeCourseId ?? "personal"');
    expect(simpleTodo).toContain('const [undoDeleteVisible, setUndoDeleteVisible] = useState(false)');
    expect(simpleTodo).toContain('const undoAvailable = undoDeleteVisible;');
    expect(simpleTodo).toContain('taskModel = useMemo');
  });

  it("keeps the mobile task editor disclosure in the active enhancer", () => {
    const enhancer = read("./add-flow-enhancer.tsx");

    expect(enhancer).toContain(".lifeos-task-more-options");
    expect(enhancer).toContain('.item-form[data-lifeos-task-details="collapsed"]');
    expect(enhancer).toContain('[data-lifeos-advanced-field="true"]');
    expect(enhancer).toContain("min-height: 50px;");
  });

  it("keeps destructive task actions reachable on touch", () => {
    const css = read("./simple-todo-view.module.css");
    const mobile = read("../app/todo-mobile.css");

    expect(css).toContain(".deleteTask {");
    expect(css).toContain(".item:hover .deleteTask");
    expect(css).toContain(".headingAdd,");
    expect(mobile).toContain('button[data-lifeos-task-delete="true"]');
    expect(mobile).toContain("pointer-events: auto !important;");
    expect(mobile).toContain('button[data-lifeos-task-toggle="true"]');
  });

  it("keeps duration detail progressive in the active add-flow enhancer", () => {
    const enhancer = read("./add-flow-enhancer.tsx");

    expect(enhancer).toContain('.add-sheet [data-lifeos-duration-question="true"]');
    expect(enhancer).toContain('[data-lifeos-duration-expanded="true"]');
    expect(enhancer).toContain('[data-lifeos-duration-required="true"]');
    expect(enhancer).toContain(".lifeos-duration-toggle");
  });
});
