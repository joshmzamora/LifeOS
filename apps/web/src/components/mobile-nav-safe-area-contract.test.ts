import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile navigation safe-area sizing", () => {
  it("keeps the shared nav height safe-area aware instead of forcing a fixed phone height", () => {
    const css = read("../app/mobile-first.css");

    expect(css).toContain("--m-bottom: calc(var(--m-nav) + env(safe-area-inset-bottom));");
    expect(css).toContain("calc(var(--m-bottom) + 24px)");
    expect(css).toContain(".mobile-quick-add { display: none !important; }");
    expect(css).toContain("display: none !important;");
    expect(css).toContain("max(var(--m-gutter), env(safe-area-inset-left))");
  });
});
