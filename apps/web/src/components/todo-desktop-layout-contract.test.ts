import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("desktop To Do layout", () => {
  it("uses the desktop canvas and adds a third column on ultra-wide screens", () => {
    const css = read("./simple-todo-view.module.css");

    expect(css).toContain("width: 100%;");
    expect(css).toContain("max-width: none;");
    expect(css).toContain("grid-template-columns: repeat(2, minmax(360px, 1fr));");
    expect(css).toContain("@media (min-width: 1800px)");
    expect(css).toContain("grid-template-columns: repeat(3, minmax(360px, 1fr));");
  });
});
