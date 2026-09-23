import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("current mobile interaction contract", () => {
  it("tracks the current LifeOS navigation model for native back gestures", () => {
    const chrome = read("./native-app-chrome.tsx");

    expect(chrome).toContain('["week", "upcoming", "todo", "gym", "utd", "more", "settings"]');
    expect(chrome).not.toContain('["today", "todo", "week", "inbox", "settings"]');
    expect(chrome).toContain("LIFEOS_CORE_NAVIGATE_EVENT");
    expect(chrome).toContain("new CustomEvent<AppView>");
    expect(chrome).not.toContain("VIEW_IDS.indexOf(target)");
  });

  it("binds task swipe actions to stable task hooks instead of generated CSS classes", () => {
    const chrome = read("./native-app-chrome.tsx");
    const todo = read("./simple-todo-view.tsx");

    expect(todo).toContain('data-lifeos-task-row="true"');
    expect(todo).toContain('data-lifeos-task-toggle="true"');
    expect(todo).toContain('data-lifeos-task-edit="true"');
    expect(todo).toContain('data-lifeos-task-delete="true"');
    expect(chrome).toContain('[data-lifeos-task-row="true"]');
    expect(chrome).toContain('[data-lifeos-task-toggle="true"]');
    expect(chrome).toContain('[data-lifeos-task-edit="true"]');
    expect(chrome).toContain("dataset.lifeosTaskCompleted");
  });

  it("keeps the fallback mobile primary nav at five columns", () => {
    const globals = read("../app/globals.css");

    expect(globals).toContain(".mobile-nav-wrap .primary-nav{grid-template-columns:repeat(5,1fr);gap:2px}");
    expect(globals).not.toContain(".mobile-nav-wrap .primary-nav{grid-template-columns:repeat(4,1fr);gap:2px}");
  });
});
