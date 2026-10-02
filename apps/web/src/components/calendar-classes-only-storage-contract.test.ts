import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("calendar classes-only storage resilience", () => {
  it("keeps profile titles independent from malformed manual-title storage", () => {
    const source = read("./calendar-classes-only.tsx");
    const profileRead = source.indexOf("resolvePersonalProfile(profileLocalStorage())");
    const manualRead = source.indexOf("JSON.parse(profileLocalStorage().getItem(MANUAL_CLASS_TITLES_STORAGE_KEY)");
    const firstCatch = source.indexOf("} catch {", profileRead);
    const secondCatch = source.indexOf("} catch {", manualRead);

    expect(profileRead).toBeGreaterThan(-1);
    expect(manualRead).toBeGreaterThan(profileRead);
    expect(firstCatch).toBeGreaterThan(profileRead);
    expect(firstCatch).toBeLessThan(manualRead);
    expect(secondCatch).toBeGreaterThan(manualRead);
    expect(source).toContain("return titles;");
  });
});
