import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile add-sheet type switch accessibility", () => {
  it("keeps the standalone type switch buttons at the mobile touch-target floor", () => {
    const css = read("../app/mobile-compat-native-features.css");
    const selector = 'html[data-lifeos-standalone="true"] .add-sheet .kind-switch button {';
    const start = css.indexOf(selector);
    expect(start).toBeGreaterThan(-1);
    expect(css.slice(start, start + 180)).toContain("min-height: 44px;");
  });
});
