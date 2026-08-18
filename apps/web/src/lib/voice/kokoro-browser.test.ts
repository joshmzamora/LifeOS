import { describe, expect, it } from "vitest";
import { isAppleMobileDeviceForNeuralVoice } from "./kokoro-browser";

describe("neural voice platform guard", () => {
  it("uses the system voice path on iPhone and iPad", () => {
    expect(isAppleMobileDeviceForNeuralVoice(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)",
      "iPhone",
      5,
    )).toBe(true);
    expect(isAppleMobileDeviceForNeuralVoice(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15",
      "MacIntel",
      5,
    )).toBe(true);
  });

  it("keeps neural voice eligible on desktop browsers", () => {
    expect(isAppleMobileDeviceForNeuralVoice(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      "MacIntel",
      0,
    )).toBe(false);
    expect(isAppleMobileDeviceForNeuralVoice(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      "Win32",
      0,
    )).toBe(false);
  });
});
