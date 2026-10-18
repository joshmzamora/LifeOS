import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

// Contracts follow the current feature owners after component extraction.
function readNativeAppChromeSource(): string {
  return [
    "./native-app-chrome.tsx",
    "../lib/pwa/native-app-chrome-runtime.ts",
    "../lib/pwa/native-app-chrome-gestures.ts",
  ].map(read).join("\n");
}

function readSimpleTodoViewSource(): string {
  return [
    "./simple-todo-view.tsx",
    "./simple-todo-task-list.tsx",
  ].map(read).join("\n");
}

describe("current mobile interaction contract", () => {
  it("tracks the current LifeOS navigation model for native back gestures", () => {
    const chrome = readNativeAppChromeSource();

    expect(chrome).toContain('["week", "upcoming", "todo", "roommates", "utd", "more", "settings"]');
    expect(chrome).not.toContain('["today", "week"');
    expect(chrome).toContain("LIFEOS_CORE_NAVIGATE_EVENT");
    expect(chrome).toContain("new CustomEvent<AppView>");
    expect(chrome).not.toContain("VIEW_IDS.indexOf(target)");
  });

  it("binds task swipe actions to stable task hooks instead of generated CSS classes", () => {
    const chrome = readNativeAppChromeSource();
    const todo = readSimpleTodoViewSource() + read("./todo-task-actions.tsx");

    expect(todo).toContain('data-lifeos-task-row="true"');
    expect(todo).toContain('data-lifeos-task-toggle="true"');
    expect(todo).toContain('data-lifeos-task-edit="true"');
    expect(todo).toContain('data-lifeos-task-delete="true"');
    expect(chrome).toContain('[data-lifeos-task-row="true"]');
    expect(chrome).toContain('[data-lifeos-task-toggle="true"]');
    expect(chrome).toContain('[data-lifeos-task-edit="true"]');
    expect(chrome).toContain("dataset.lifeosTaskCompleted");
  });

  it("uses four columns for the mobile primary navigation", () => {
    const navigation = read("./navigation.tsx");
    const mobile = read("../app/styles/product.css");

    expect(navigation).not.toContain('{ id: "roommates", label: "Roommates"');
    expect(mobile).toContain('[data-destination-count="4"] { grid-template-columns: repeat(4, minmax(0, 1fr)) !important; }');
    expect(mobile).toContain(".mobile-nav-wrap");
    expect(navigation).toContain(".navigation-simple_selection");
  });

  it("keeps native interaction presentation in the mobile stylesheet", () => {
    const chrome = readNativeAppChromeSource();
    const mobile = read("../app/lifeos.css");

    expect(chrome).not.toContain("RUNTIME_NATIVE_STYLES");
    expect(chrome).not.toContain("data-lifeos-native-runtime");
    expect(mobile).toContain(".lifeos-edge-back-indicator");
    expect(mobile).toContain('[data-lifeos-task-row="true"]');
  });
});
