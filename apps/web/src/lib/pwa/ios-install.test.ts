import { describe, expect, it } from "vitest";
import {
  isAppleMobileDevice,
  isMobileDevice,
  shouldRequireMobileInstall,
} from "./ios-install";

describe("iOS installation detection", () => {
  it("recognizes iPhone and touch-mode iPad user agents", () => {
    expect(isAppleMobileDevice({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)" })).toBe(true);
    expect(isAppleMobileDevice({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)", platform: "MacIntel", maxTouchPoints: 5 })).toBe(true);
    expect(isAppleMobileDevice({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)", platform: "MacIntel", maxTouchPoints: 0 })).toBe(false);
  });

  it("recognizes other mobile browsers without treating desktop as mobile", () => {
    expect(isMobileDevice({ userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) Mobile" })).toBe(true);
    expect(isMobileDevice({ userAgent: "Mozilla/5.0 (Linux; Android 16; SM-X920)" })).toBe(true);
    expect(isMobileDevice({ userAgent: "Mozilla/5.0 (X11; CrOS x86_64)", coarsePointer: true })).toBe(true);
    expect(isMobileDevice({ userAgent: "Mozilla/5.0 (X11; CrOS x86_64)", coarsePointer: false })).toBe(false);
    expect(isMobileDevice({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" })).toBe(false);
  });

  it("requires installation only outside standalone mode", () => {
    const iphone = { userAgent: "Mozilla/5.0 (iPhone)", displayModeStandalone: false };
    expect(shouldRequireMobileInstall(iphone)).toBe(true);
    expect(shouldRequireMobileInstall({ ...iphone, navigatorStandalone: true })).toBe(false);
    expect(shouldRequireMobileInstall({ ...iphone, displayModeStandalone: true })).toBe(false);
  });
});
