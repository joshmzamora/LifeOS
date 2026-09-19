import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("desktop canvas and readability", () => {
  it("lets every primary screen use the available workspace", () => {
    const css = read("../app/shared-presentation.css");

    expect(css).toContain(".week-view,");
    expect(css).toContain('[data-simple-todo-view="true"],');
    expect(css).toContain(".unified-campus-view,");
    expect(css).toContain(".unified-more-view,");
    expect(css).toContain(".settings-view");
    expect(css).toContain("width: 100% !important;");
    expect(css).toContain("max-width: none !important;");
  });

  it("strengthens muted text and dividers in both desktop themes", () => {
    const css = read("../app/shared-presentation.css");

    expect(css).toContain("--ink-soft: #4b5851;");
    expect(css).toContain("--line: #cbd4ce;");
    expect(css).toContain("--ink-soft: #b5bfce;");
    expect(css).toContain("--line: #343d4d;");
  });

  it("uses multi-column desktop layouts for campus and chores", () => {
    const sharedCss = read("../app/shared-presentation.css");
    const choreCss = read("./chore-board.module.css");
    const choreComponent = read("./chore-board.tsx");

    expect(sharedCss).toContain("repeat(auto-fit, minmax(min(100%, 420px), 1fr))");
    expect(choreCss).toContain("grid-template-columns: repeat(2, minmax(0, 1fr));");
    expect(choreComponent).toContain("styles.sectionGrid");
  });
});
