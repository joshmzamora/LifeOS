import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("To Do add behavior", () => {
  it("opens the task editor directly without an add-kind picker", () => {
    const page = read("../app/page.tsx");
    const surface = read("./todo-surface.tsx");
    const mobileTodo = read("../app/mobile-todo-accessibility.css");

    expect(page).not.toContain("TodoAddKindPickerBridge");
    expect(page).not.toContain("todo-add-kind-picker-bridge");
    expect(surface).toContain('initialKind="task"');
    expect(surface).toContain("onAdd={openAdd}");

    const kindSwitchRule = mobileTodo.indexOf(
      'html[data-lifeos-standalone="true"][data-lifeos-todo-view="true"] .add-sheet .kind-switch',
    );
    const mobileMedia = mobileTodo.indexOf("@media (max-width: 720px)");
    expect(kindSwitchRule).toBeGreaterThanOrEqual(0);
    expect(kindSwitchRule).toBeLessThan(mobileMedia);
    expect(mobileTodo.slice(kindSwitchRule, mobileMedia)).toContain("display: none !important;");
  });

  it("shows only one More options disclosure in the standalone mobile task editor", () => {
    const mobileTodo = read("../app/mobile-todo-accessibility.css");

    expect(mobileTodo).toContain(".add-sheet .lifeos-task-more-options");
    expect(mobileTodo).toContain(
      ".item-form > .lifeos-task-more-options:not(:has(~ .lifeos-task-more-options))",
    );
  });
});
