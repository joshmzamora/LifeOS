import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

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
