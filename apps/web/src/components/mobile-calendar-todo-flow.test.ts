import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile Calendar and To Do flow", () => {
  it("keeps one To Do control path instead of rendering hidden mobile duplicates", () => {
    const todo = read("./todo-view.tsx");

    expect(todo).toContain('data-todo-toolbar="true"');
    expect(todo).toContain('data-todo-filters="true"');
    expect(todo).toContain('data-outlook-todo-filters="true"');
    expect(todo).not.toContain("data-outlook-todo-sectionbar");
    expect(todo).not.toContain("data-outlook-todo-mobile-search");
    expect(todo).not.toContain("data-outlook-todo-add");
    expect(todo).not.toContain("data-todo-mobile-star");
  });

  it("starts the secondary completed list collapsed", () => {
    const todo = read("./todo-view.tsx");

    expect(todo).toContain("const [completedOpen, setCompletedOpen] = useState(false);");
    expect(todo).toContain('aria-controls="todo-completed-list"');
  });

  it("keeps phone task controls at touch-safe sizes", () => {
    const css = read("./todo-view.module.css");

    expect(css).toContain("grid-template-columns: 44px minmax(0, 1fr) 44px;");
    expect(css).toContain(".check { width: 44px; height: 44px; }");
    expect(css).toContain(".more { width: 44px; height: 44px; opacity: .62; }");
    expect(css).toContain("width: 44px;\n    min-width: 44px;\n    min-height: 44px;");
  });

  it("does not shrink Calendar focus controls below the mobile touch contract", () => {
    const css = read("../app/mobile-calendar-focus.css");

    expect(css).toContain('data-mobile-calendar-focus="true"] > header [class*="controls"] button');
    expect(css).toContain("width: 44px !important;\n    min-width: 44px !important;\n    height: 44px !important;\n    min-height: 44px !important;");
    expect(css).toContain('data-mobile-calendar-focus="true"] .lifeos-outlook-view-switch button');
    expect(css).toContain("min-height: 44px !important;");
    expect(css).not.toContain("min-height: 26px !important;");
    expect(css).not.toContain("min-width: 31px !important;");
  });

  it("keeps Calendar multi-view visibility owned by the Outlook view contract", () => {
    const css = read("../app/responsive-presentation.css");

    expect(css).toContain('data-outlook-view="day"');
    expect(css).toContain('data-outlook-view="three"');
    expect(css).toContain('data-outlook-view="week"');
    expect(css).toContain('[class*="dayColumn"]:not([data-outlook-hidden="true"])');
    expect(css).toContain('[class*="allDayColumn"]:not([data-outlook-hidden="true"])');
  });

  it("separates Calendar navigation state from one-time editor presets", () => {
    const directAdd = read("./calendar-direct-add-bridge.tsx");
    const selectedDate = read("./mobile-selected-date-bridge.tsx");

    expect(directAdd).toContain('const CALENDAR_ADD_CONTEXT_STORAGE_KEY = "lifeos.calendar-add-context.v1";');
    expect(directAdd).toContain("if (!event.isTrusted && markCalendarAddContext())");
    expect(directAdd).not.toContain("return Boolean(window.sessionStorage.getItem(SELECTED_DATE_STORAGE_KEY));");

    expect(selectedDate).toContain('const CALENDAR_ADD_CONTEXT_STORAGE_KEY = "lifeos.calendar-add-context.v1";');
    expect(selectedDate).toContain('window.sessionStorage.getItem(CALENDAR_ADD_CONTEXT_STORAGE_KEY) !== "true"');
    expect(selectedDate).toContain("window.sessionStorage.removeItem(CALENDAR_ADD_CONTEXT_STORAGE_KEY);");
    expect(selectedDate).not.toContain("window.sessionStorage.removeItem(SELECTED_DATE_STORAGE_KEY);");
  });
});
