import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile navigation safe-area sizing", () => {
  it("keeps the shared nav height safe-area aware instead of forcing a fixed phone height", () => {
    const css = read("../app/lifeos.css");

    expect(css).toContain("--m-bottom: calc(var(--m-nav) + env(safe-area-inset-bottom));");
    expect(css).toContain("calc(var(--m-bottom) + 24px)");
    expect(css).toContain(".mobile-nav-wrap");
    expect(css).toContain("display: none !important;");
    expect(css).toContain("max(var(--m-gutter), env(safe-area-inset-left))");
    expect(css).toContain('html[data-lifeos-keyboard="true"] body .app-shell .mobile-nav-wrap');
    expect(css).toContain("visibility: hidden;");
  });

  it("uses compact More destinations with readable supporting labels", () => {
    const css = read("../app/styles/mobile.css");
    expect(css).toContain("html body .workspace .unified-more-list > button {");
    expect(css).toContain("min-height: 60px;");
    expect(css).toContain("html body .workspace .unified-more-list > button small {");
    expect(css).toContain("text-overflow: ellipsis;");
  });
});
