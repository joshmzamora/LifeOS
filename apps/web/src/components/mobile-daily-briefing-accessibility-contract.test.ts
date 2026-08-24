import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./daily-briefing-card.module.css", import.meta.url), "utf8");

describe("mobile daily briefing accessibility contract", () => {
  it("keeps the expanded review action at the 44px mobile touch-target floor", () => {
    expect(css).toMatch(/@media \(max-width: 720px\)[\s\S]*?\.reviewRow button \{[\s\S]*?min-height:\s*44px;/);
  });
});
