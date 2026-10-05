import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile calendar comparison accessibility", () => {
  it("keeps comparison actions at the mobile touch-target floor", () => {
    const css = read("../app/calendar-profile-compare.css");

    expect(css).toContain('[class*="calendar-profile-compare_action"] button');
    expect(css).toContain('[class*="calendar-profile-compare_dateControls"] button');
    expect(css).toContain('[class*="calendar-profile-compare_profilePickerHeader"] > button');
    expect(css).toContain('[class*="calendar-profile-compare_profilePickerFooter"] button');
    expect(css).toContain("min-width: 44px !important;");
    expect(css).toContain("min-height: 44px !important;");
  });
});
