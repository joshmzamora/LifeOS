import { describe, expect, it } from "vitest";
import {
  inferInstallStepAfterHandoff,
  immediateInstallStepForSignal,
  type InstallHandoffEvidence,
} from "./install-coach-sync";

function evidence(overrides: Partial<InstallHandoffEvidence> = {}): InstallHandoffEvidence {
  return {
    startedAt: 1_000,
    endedAt: 2_000,
    sawBlur: true,
    sawHidden: false,
    sawPageHide: false,
    suspensionGaps: 0,
    ...overrides,
  };
}

describe("install coach sync", () => {
  it("follows the Safari menu as soon as the page loses focus", () => {
    expect(immediateInstallStepForSignal("menu", "blur")).toBe("share");
  });

  it("treats a deeper hidden native sheet as reaching Add to Home Screen", () => {
    expect(immediateInstallStepForSignal("share", "hidden")).toBe("home");
  });

  it("uses a short handoff as one install step", () => {
    expect(inferInstallStepAfterHandoff("menu", evidence())).toBe("share");
  });

  it("uses hidden or suspended Safari UI as evidence of a deeper handoff", () => {
    expect(inferInstallStepAfterHandoff("menu", evidence({ sawHidden: true, endedAt: 2_800 }))).toBe("home");
    expect(inferInstallStepAfterHandoff("share", evidence({ suspensionGaps: 1, endedAt: 4_000 }))).toBe("confirm");
  });

  it("can reach confirmation after a long menu-to-system-sheet handoff", () => {
    expect(inferInstallStepAfterHandoff("menu", evidence({ endedAt: 7_000 }))).toBe("confirm");
  });

  it("only advances confirmation to launch after a real native handoff", () => {
    expect(inferInstallStepAfterHandoff("confirm", evidence())).toBe("launch");
    expect(inferInstallStepAfterHandoff("confirm", evidence({ sawBlur: false, endedAt: 1_100 }))).toBe("confirm");
  });
});
