import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile calendar comparison accessibility", () => {
  it("keeps desktop comparison controls touch-safe when rendered in standalone mode", () => {
    const css = read("./calendar-profile-compare.module.css");

    expect(css).toContain(".fullscreenButton");
    expect(css).toContain(".dateControls button");
    expect(css).toContain(".profilePickerHeader > button");
    expect(css).toContain(".profilePickerFooter button");
    expect(css).toContain("min-width: 44px !important;");
    expect(css).toContain("min-height: 44px !important;");
  });
});
