import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile routine accessibility", () => {
  it("keeps the standalone routine add action touch-safe in the component owner", () => {
    const css = read("../app/lifeos.css");

    expect(css).toContain('html[data-lifeos-standalone="true"]');
    expect(css).toContain("min-height: 44px;");
  });
});
