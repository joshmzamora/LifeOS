import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("desktop To Do layout", () => {
  it("caps the document width on ultra-wide screens", () => {
    const css = read("./simple-todo-view.module.css");

    expect(css).toContain("width: min(100%, 1320px);");
    expect(css).toContain("max-width: 1320px;");
    expect(css).toContain("grid-template-columns: repeat(2, minmax(360px, 1fr));");
  });
});
