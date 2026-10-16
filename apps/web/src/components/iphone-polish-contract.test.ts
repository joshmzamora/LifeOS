import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("iPhone LifeOS polish", () => {
  it("keeps the standalone phone shell safe-area aware and readable", () => {
    const css = read("../app/lifeos.css");

    expect(css).toContain("html body .app-shell .mobile-nav-wrap");
    expect(css).toContain("max(var(--m-gutter), env(safe-area-inset-right))");
    expect(css).toContain("--lifeos-visual-viewport-height");
    expect(css).toContain("min-height: 48px;");
    expect(css).not.toContain("Mobile refinement (consolidated");
  });

  it("keeps primary To Do rows thumb-sized", () => {
    const featureCss = read("../app/lifeos.css");

    expect(featureCss).toContain("min-height: 48px !important;");
    expect(featureCss).toContain('button[data-lifeos-task-toggle="true"]');
    expect(featureCss).toContain('button[data-lifeos-task-delete="true"]');
    expect(featureCss).toContain("grid-template-columns: 44px minmax(0, 1fr) 44px;");
  });

  it("keeps the bottom navigation legible while using one Liquid Glass surface", () => {
    const navigation = read("../app/lifeos.css");
    const mobile = read("../app/lifeos.css");

    expect(navigation).toContain("min-height: 55px;");
    expect(navigation).toContain("font-size: 11px;");
    expect(navigation).toContain(".navigation-simple_selection {");
    expect(navigation).toContain("backdrop-filter:");
    expect(navigation).not.toContain(".item::before {");

    expect(mobile).toContain("border-radius: 26px;");
    expect(mobile).toContain("--ios27-blur: blur(28px) saturate(180%);");
    expect(mobile).toContain("backdrop-filter: var(--ios27-blur);");
    expect(mobile).toContain("@media (prefers-reduced-transparency: reduce)");
    expect(mobile).toContain("max(8px, env(safe-area-inset-bottom))");
  });
});
