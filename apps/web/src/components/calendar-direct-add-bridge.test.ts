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

    expect(source).toContain("if (pendingAppliedTitle && !proposalSheet)");
    expect(source).toContain("rememberManualClassTitle(pendingAppliedTitle);");
    expect(source).toContain("pendingAppliedTitle = title;\n      apply.click();");
    expect(source).not.toContain("rememberManualClassTitle(title);\n      apply.click();");
  });

  it("notifies the active calendar after same-tab manual-title storage changes", () => {
    const bridge = readBridge();
    const calendar = readFileSync(fileURLToPath(new URL("./calendar-classes-only.tsx", import.meta.url)), "utf8");
    const sheet = readFileSync(fileURLToPath(new URL("./add-item-sheet.tsx", import.meta.url)), "utf8");

    expect(bridge).toContain("window.dispatchEvent(new CustomEvent(MANUAL_CLASS_TITLES_CHANGE_EVENT));");
    expect(sheet).toContain('type: "rename"');
    expect(sheet).toContain('type: "delete"');
    expect(calendar).toContain('window.addEventListener(MANUAL_CLASS_TITLES_CHANGE_EVENT, handleManualTitlesChange);');
    expect(calendar).toContain('window.removeEventListener(MANUAL_CLASS_TITLES_CHANGE_EVENT, handleManualTitlesChange);');
    expect(calendar).toContain("titles.includes(detail.previousTitle)");
  });
});
