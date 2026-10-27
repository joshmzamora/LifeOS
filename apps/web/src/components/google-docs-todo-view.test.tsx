import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Task } from "@lifeos/core";
import { GoogleDocsTodoView, JOSH_TODO_GOOGLE_DOC_URL } from "./google-docs-todo-view";

describe("Josh's Google Docs To Do entry", () => {
  it("opens the existing Google Doc with no quick-add fields", () => {
    const html = renderToStaticMarkup(createElement(GoogleDocsTodoView, { tasks: [] }));
    expect(html).toContain(JOSH_TODO_GOOGLE_DOC_URL.replace(/&/g, "&amp;"));
    expect(html).toContain('target="_blank"');
    expect(html).toContain("Open To Do in Google Docs");
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("<form");
    expect(html).not.toContain("Add task");
  });
  it("preserves saved tasks in a read-only archive under their original list markers", () => {
    const base = {
      completed: false, priority: "normal" as const, schedulingType: "flexible" as const,
      createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-01T00:00:00Z",
    };
    const tasks: Task[] = [
      { ...base, id: "a", title: "Buy groceries" },
      { ...base, id: "b", title: "Lab review", notes: "LifeOS list: academic:utd-phys-2325-f26" },
      { ...base, id: "c", title: "Other task", notes: "LifeOS list: future:list", completed: true },
    ];
    const html = renderToStaticMarkup(createElement(GoogleDocsTodoView, { tasks }));
    expect(html).toContain("Previously saved LifeOS tasks (3)");
    expect(html).toContain("Personal saved tasks");
    expect(html).toContain("PHYS 2325 saved tasks");
    expect(html).toContain("future:list saved tasks");
    expect(html).toContain("Other task");
    expect(html).not.toContain('type="submit"');
  });
});
