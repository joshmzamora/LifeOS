import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile connection banner presentation", () => {
  it("keeps the offline retry action at the mobile touch-target floor", () => {
    const css = read("../app/mobile-first.css");

    expect(css).toContain(".connection-banner button,");
    expect(css).toContain("min-height: var(--m-touch);");
  });
});
