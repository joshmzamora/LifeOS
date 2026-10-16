import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile calendar comparison accessibility", () => {
  it("keeps desktop comparison controls touch-safe when rendered in standalone mode", () => {
    const css = read("../app/lifeos.css");

    expect(css).toContain(".calendar-profile-compare_fullscreenButton");
    expect(css).toContain(".calendar-profile-compare_dateControls button");
    expect(css).toContain(".calendar-profile-compare_profilePickerHeader > button");
    expect(css).toContain(".calendar-profile-compare_profilePickerFooter button");
    expect(css).toContain("min-width: 44px !important;");
    expect(css).toContain("min-height: 44px !important;");
  });
});
