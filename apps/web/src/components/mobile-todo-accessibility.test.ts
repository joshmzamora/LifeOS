import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile To Do accessibility", () => {
  it("keeps filter buttons above the 44px touch-target floor in the active mobile owner", () => {
    const css = read("../app/todo-mobile.css");
    const start = css.indexOf('[data-simple-todo-view="true"] button[data-lifeos-task-toggle="true"] {');

    expect(start).toBeGreaterThan(-1);
    expect(css.slice(start, start + 300)).toContain("height: 48px !important;");
    expect(css).toContain('[data-simple-todo-view="true"] button[data-lifeos-task-delete="true"]');
  });
});
