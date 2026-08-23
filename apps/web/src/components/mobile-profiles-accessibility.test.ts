import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile profiles accessibility", () => {
  it("keeps calendar subscription actions touch-safe on phones", () => {
    const css = read("./mobile-profiles-surface.module.css");
    const phoneMedia = css.indexOf("@media (max-width: 720px)");
    const actionRule = css.indexOf(".subscriptionActions button {", phoneMedia);

    expect(phoneMedia).toBeGreaterThan(-1);
    expect(actionRule).toBeGreaterThan(phoneMedia);
    expect(css.slice(actionRule, actionRule + 140)).toContain("min-height: 44px;");
    expect(css.slice(actionRule, actionRule + 140)).not.toContain("min-height: 42px;");
  });
});
