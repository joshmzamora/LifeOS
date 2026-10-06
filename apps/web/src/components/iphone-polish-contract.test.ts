import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("iPhone LifeOS polish", () => {
  it("keeps the standalone phone shell safe-area aware and readable", () => {
    const css = read("../app/mobile-first.css");

    expect(css).toContain("html body .app-shell .mobile-nav-wrap");
    expect(css).toContain("max(var(--m-gutter), env(safe-area-inset-right))");
    expect(css).toContain("--lifeos-visual-viewport-height");
    expect(css).toContain("min-height: 48px;");
    expect(css).not.toContain("Mobile refinement (consolidated");
  });

  it("keeps primary To Do rows thumb-sized", () => {
    const mobileCss = read("../app/todo-mobile.css");
    const featureCss = read("./simple-todo-view.module.css");

    expect(mobileCss).toContain("min-height: 48px !important;");
    expect(mobileCss).toContain('button[data-lifeos-task-toggle="true"]');
    expect(mobileCss).toContain('button[data-lifeos-task-delete="true"]');
    expect(featureCss).toContain("grid-template-columns: 44px minmax(0, 1fr) 44px;");
  });

  it("keeps the bottom navigation legible without increasing its footprint", () => {
    const css = read("./navigation-simple.module.css");

    expect(css).toContain("min-height: 55px;");
    expect(css).toContain("font-size: 11px;");
    expect(css).not.toContain(".item::before {");
  });
});
