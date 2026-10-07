import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("current mobile interaction contract", () => {
  it("tracks the current LifeOS navigation model for native back gestures", () => {
    const chrome = read("./native-app-chrome.tsx");

    expect(chrome).toContain('["week", "upcoming", "todo", "roommates", "utd", "more", "settings"]');
    expect(chrome).not.toContain('["today", "week"');
    expect(chrome).toContain("LIFEOS_CORE_NAVIGATE_EVENT");
    expect(chrome).toContain("new CustomEvent<AppView>");
    expect(chrome).not.toContain("VIEW_IDS.indexOf(target)");
  });

  it("binds task swipe actions to stable task hooks instead of generated CSS classes", () => {
    const chrome = read("./native-app-chrome.tsx");
    const todo = read("./simple-todo-view.tsx") + read("./todo-task-actions.tsx");

    expect(todo).toContain('data-lifeos-task-row="true"');
    expect(todo).toContain('data-lifeos-task-toggle="true"');
    expect(todo).toContain('data-lifeos-task-edit="true"');
    expect(todo).toContain('data-lifeos-task-delete="true"');
    expect(chrome).toContain('[data-lifeos-task-row="true"]');
    expect(chrome).toContain('[data-lifeos-task-toggle="true"]');
    expect(chrome).toContain('[data-lifeos-task-edit="true"]');
    expect(chrome).toContain("dataset.lifeosTaskCompleted");
  });

  it("keeps the mobile primary nav at five columns in its canonical owner", () => {
    const navigation = read("./navigation-simple.module.css");
    const mobile = read("../app/mobile-first.css");

    expect(navigation).toContain("grid-template-columns: repeat(5, minmax(0, 1fr)) !important;");
    expect(mobile).toContain(".mobile-nav-wrap");
    expect(mobile).not.toContain("repeat(4, minmax(0, 1fr))");
  });

  it("keeps native interaction presentation in the mobile stylesheet", () => {
    const chrome = read("./native-app-chrome.tsx");
    const mobile = read("../app/mobile-first.css");

    expect(chrome).not.toContain("RUNTIME_NATIVE_STYLES");
    expect(chrome).not.toContain("data-lifeos-native-runtime");
    expect(mobile).toContain(".lifeos-edge-back-indicator");
    expect(mobile).toContain('[data-lifeos-task-row="true"]');
  });
});
