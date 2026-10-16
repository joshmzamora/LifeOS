import { afterEach, describe, expect, it, vi } from "vitest";
import { PHONE_COMPARE_QUERY, usesMobileCalendarCompare } from "./calendar-compare-layout";

afterEach(() => vi.unstubAllGlobals());

describe("calendar comparison layout", () => {
  it.each([
    [390, 844, true, true],
    [844, 390, true, true],
    [932, 430, true, true],
    [844, 390, false, false],
    [1024, 768, true, false],
    [1440, 900, false, false],
    [390, 844, false, true],
  ])("routes %ix%i, installed=%s to mobile=%s", (width, height, installed, mobile) => {
    vi.stubGlobal("window", { matchMedia: (query: string) => ({ matches:
      query === "(max-width: 720px)" ? width <= 720
        : query === PHONE_COMPARE_QUERY ? width <= 720 || (width <= 1024 && height <= 500 && width > height)
          : false,
    }) });
    vi.stubGlobal("document", { documentElement: { dataset: { lifeosStandalone: String(installed) } } });
    vi.stubGlobal("navigator", { standalone: installed });
    expect(usesMobileCalendarCompare()).toBe(mobile);
  });
});
