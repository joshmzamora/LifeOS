import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile add-sheet type switch accessibility", () => {
  it("keeps the type switch buttons at the mobile touch-target floor", () => {
    const css = read("../app/mobile-compat-native-features.css");
    const mobileBlock = css.match(/@media \(max-width: 720px\) \{([\s\S]*?)\n\}/)?.[1];
    const kindSwitchRule = mobileBlock?.match(/\.add-sheet \.kind-switch button \{([\s\S]*?)\}/)?.[1];

    expect(kindSwitchRule).toBeDefined();
    expect(kindSwitchRule).toContain("min-height: 44px;");
  });
});
