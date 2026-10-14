import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

// Contracts follow the current feature owners after component extraction.
function readChoreBoardSource(): string {
  return [
    "./chore-board.tsx",
    "./chore-sections.tsx",
  ].map(read).join("\n");
}

describe("desktop canvas and readability", () => {
  it("keeps canvas views wide and To Do at a readable document width", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain(".week-view,");
    expect(css).toContain("width: min(760px, 100%);");
    expect(css).toContain(".unified-campus-view,");
    expect(css).toContain(".unified-more-view,");
    expect(css).toContain(".settings-view");
    expect(css).toContain("width: 100% !important;");
    expect(css).toContain("max-width: none !important;");
  });

  it("keeps Calendar wide without reserving an empty desktop rail", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain("--lifeos-desktop-reading: 1040px;");
    expect(css).toContain(".app-shell[data-active-view=\"week\"] .workspace");
    expect(css).not.toContain("grid-template-columns: minmax(0, 1fr) 360px;");
  });

  it("keeps readable desktop palette tokens in the theme owner", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain('html[data-lifeos-desktop-web="true"][data-lifeos-theme="light"]');
    expect(css).toContain("--ink-soft: #5f5e59;");
    expect(css).toContain("--line: #dcdcd5;");
    expect(css).toContain('html[data-lifeos-desktop-web="true"][data-lifeos-theme="dark"]');
    expect(css).toContain("--ink-soft: #a7a7ae;");
    expect(css).toContain("--line: #2b2c30;");
  });

  it("uses multi-column desktop layouts for campus and chores", () => {
    const sharedCss = read("../app/lifeos.css");
    const choreCss = read("../app/lifeos.css");
    const choreComponent = readChoreBoardSource();
    expect(sharedCss).toContain("repeat(auto-fit, minmax(min(100%, 420px), 1fr))");
    expect(choreCss).toContain("grid-template-columns: repeat(2, minmax(0, 1fr));");
    expect(choreComponent).toContain("styles.sectionGrid");
  });
});
