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

  it("keeps Today wide without reserving an empty desktop rail", () => {
    const css = read("../app/desktop-web.css");
    expect(css).toContain("--lifeos-desktop-reading: 1040px;");
    expect(css).toContain("Hidden/optional command surfaces should never reserve an empty right rail.");
    expect(css).not.toContain("grid-template-columns: minmax(0, 1fr) 360px;");
  });

  it("keeps readable desktop palette tokens in the theme owner", () => {
    const css = read("../app/dark-theme.css");
    expect(css).toContain('html[data-lifeos-desktop-web="true"][data-lifeos-theme="light"]');
    expect(css).toContain("--ink-soft: #5f5e59;");
    expect(css).toContain("--line: #dcdcd5;");
    expect(css).toContain('html[data-lifeos-desktop-web="true"][data-lifeos-theme="dark"]');
    expect(css).toContain("--ink-soft: #a7a7ae;");
    expect(css).toContain("--line: #2b2c30;");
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
