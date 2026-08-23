import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { quickAddProposalMatchesTitle } from "./calendar-direct-add-bridge";

function readBridge(): string {
  return readFileSync(fileURLToPath(new URL("./calendar-direct-add-bridge.tsx", import.meta.url)), "utf8");
}

describe("calendar quick-add proposal ownership", () => {
  it("matches the submitted event title in the proposal", () => {
    expect(quickAddProposalMatchesTitle("Organic Chemistry", ["Organic Chemistry"])).toBe(true);
  });

  it("normalizes harmless casing and whitespace differences", () => {
    expect(quickAddProposalMatchesTitle("  Organic   Chemistry ", ["organic chemistry"])).toBe(true);
  });

  it("does not claim an unrelated proposal", () => {
    expect(quickAddProposalMatchesTitle("Organic Chemistry", ["Submit scholarship", "Gym"])).toBe(false);
  });

  it("persists manual class titles only after the apply review has closed", () => {
    const source = readBridge();
    const clickApply = source.indexOf("apply.click();");
    const persistAfterApply = source.indexOf("rememberManualClassTitle(pendingAppliedTitle)");

    expect(clickApply).toBeGreaterThan(-1);
    expect(persistAfterApply).toBeGreaterThan(clickApply);
    expect(source).not.toContain("rememberManualClassTitle(title);\n      apply.click();");
  });
});
