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
    expect(simpleTodo).toContain('type TodoTab = "tasks" | "roommates" | "completed" | "daily"');
    expect(simpleTodo).toContain("JOSH_FALL_2026_COURSES.map");
    expect(simpleTodo).toContain("onCreateTask({");
    expect(simpleTodo).toContain("Legacy To Do ID:");
    expect(simpleTodo).toContain("<TrackerDashboardV2 embedded compact");
    expect(simpleTodo).toContain('item === "tasks" ? "Tasks"');
    expect(simpleTodo).toContain('item === "completed" ? "Completed"');
    expect(simpleTodo).toContain("completedTasks.map(renderTask)");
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
    expect(simpleTodo).toContain('undoDeleteVisible && deletedTasks.current.length > 0');
    expect(simpleTodo).toContain('taskModel = useMemo');
  });

  it("shows only one More options disclosure in the standalone mobile task editor", () => {
    const mobileTodo = read("../app/mobile-todo-accessibility.css");

    expect(mobileTodo).toContain(".add-sheet .lifeos-task-more-options");
    expect(mobileTodo).toContain(
      ".item-form > .lifeos-task-more-options:not(:has(~ .lifeos-task-more-options))",
    );
  });

  it("keeps the default phone task composer focused on title and one continue action", () => {
    const mobileTodo = read("../app/mobile-todo-accessibility.css");

    expect(mobileTodo).toContain('.item-form[data-lifeos-task-details="collapsed"] .field-title input');
    expect(mobileTodo).toContain("min-height: 56px !important;");
    expect(mobileTodo).toContain(
      '.item-form[data-lifeos-task-details="collapsed"] .form-actions > .button-secondary',
    );
    expect(mobileTodo).toContain(
      '.item-form[data-lifeos-task-details="collapsed"] .form-actions > .button-primary',
    );
    expect(mobileTodo).toContain("flex: 1 1 100% !important;");
  });



  it("keeps destructive actions subtle on desktop but reachable on touch", () => {
    const css = read("./simple-todo-view.module.css");
    const mobile = read("../app/todo-minimal-mobile.css");

    expect(css).toContain(".deleteTask {");
    expect(css).toContain(".item:hover .deleteTask");
    expect(css).toContain(".headingAdd,");
    expect(mobile).toContain('button[aria-label^="Delete "]');
    expect(mobile).toContain("pointer-events: auto !important;");
    expect(mobile).toContain('[class*="headingAdd"]');
  });

  it("does not show an optional duration disclosure in the default phone review", () => {
    const mobileTodo = read("../app/mobile-todo-accessibility.css");

    expect(mobileTodo).toContain(
      '.add-sheet[data-lifeos-duration-required="false"] .lifeos-duration-toggle',
    );
    expect(mobileTodo).toContain("display: none !important;");
  });
});
