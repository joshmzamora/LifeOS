import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("To Do add behavior", () => {
  it("opens the simple academic and personal lists without the old task editor", () => {
    const page = read("../app/page.tsx");
    const surface = read("./todo-surface.tsx");
    const simpleTodo = read("./simple-todo-view.tsx");

    expect(page).not.toContain("TodoAddKindPickerBridge");
    expect(page).not.toContain("todo-add-kind-picker-bridge");
    expect(surface).toContain('import { SimpleTodoView }');
    expect(surface).toContain("createPortal(<SimpleTodoView />, workspace)");
    expect(simpleTodo).toContain('type TodoTab = "academic" | "personal"');
    expect(simpleTodo).toContain("JOSH_FALL_2026_COURSES.map");
    expect(simpleTodo).toContain('if (event.key === "Enter") addAcademic(course.id)');
    expect(simpleTodo).toContain("window.localStorage.setItem(STORAGE_KEY");
    expect(simpleTodo).toContain('hydratePersonalState("todos"');
    expect(simpleTodo).toContain('queuePersonalStateSync("todos", state)');
    expect(simpleTodo).toContain("Completed <span>{completedItems.length}</span>");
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

  it("does not show an optional duration disclosure in the default phone review", () => {
    const mobileTodo = read("../app/mobile-todo-accessibility.css");

    expect(mobileTodo).toContain(
      '.add-sheet[data-lifeos-duration-required="false"] .lifeos-duration-toggle',
    );
    expect(mobileTodo).toContain("display: none !important;");
  });
});
