import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile navigation safe-area sizing", () => {
  it("keeps the shared nav height safe-area aware instead of forcing a fixed phone height", () => {
    const css = read("../app/mobile-compat-overlays.css");

    expect(css).toContain("--lifeos-mobile-nav-height: calc(58px + env(safe-area-inset-bottom));");
    expect(css).toContain("padding-bottom: calc(66px + env(safe-area-inset-bottom)) !important;");
    expect(css).toContain(".mobile-quick-add {");
    expect(css).toContain("display: none !important;");
    expect(css).not.toContain("--lifeos-mobile-nav-height: calc(68px + max(env(safe-area-inset-bottom), 7px));");
  });
});
