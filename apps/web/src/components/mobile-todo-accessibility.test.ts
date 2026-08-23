import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile To Do accessibility", () => {
  it("keeps filter buttons at least 44px tall", () => {
    const page = read("../app/page.tsx");
    const css = read("../app/mobile-todo-accessibility.css");

    expect(page).toContain('import "./mobile-todo-accessibility.css";');
    expect(css).toContain('[data-todo-view="true"] [class*="filters"] button');
    expect(css).toContain("min-height: 44px !important;");
    expect(css).not.toContain("min-height: 40px");
  });
});
