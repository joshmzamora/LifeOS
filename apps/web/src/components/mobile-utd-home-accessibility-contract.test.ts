import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile UTD accessibility", () => {
  it("keeps the current UTD hub and feature controls touch-safe", () => {
    const mobile = read("../app/mobile-first.css");
    const hub = read("./utd-five-tab-hub.module.css");
    const shell = read("./lifeos-four-part-shell-legacy.tsx");
    const utdHub = read("./utd-hub.tsx");
    const utdHome = read("./utd-my-home.module.css");

    expect(hub).toContain(".campusLinks a");
    expect(hub).toContain("min-height: 44px;");
    expect(mobile).toContain("scroll-snap-type: x mandatory;");
    expect(mobile).toContain("flex: 0 0 min(82vw, 320px);");
    expect(mobile).toContain("grid-template-columns: minmax(0, 1fr);");
    expect(mobile).toContain("overflow: visible;");
    expect(mobile).toContain(".unified-campus-view .dhw-category-heading");
    expect(mobile).toContain("min-height: 48px;");
    expect(shell).toContain('aria-label="UTD hours summary"');
    expect(shell).toContain('aria-label="Dining Hall West status"');
    expect(utdHub).toContain('aria-label="UT Dallas quick answers"');
    expect(utdHub).toContain("Dining Hall West");
    expect(utdHub).toContain("Activity Center");
    expect(utdHub).toContain("McDermott Library");
    expect(utdHome).toContain(".mobileAnswerList");
    expect(utdHome).toContain(".desktopHomeOnly");
    expect(utdHub).toContain("rankUtdHomeModules");
    expect(utdHub).toContain("Automatic order");
    expect(utdHub).toContain("Adapts automatically");
    expect(utdHub).not.toContain("mobileCustomize");
    expect(utdHub).toContain("UTD settings");
    expect(utdHub).toContain("rankUtdHomeModules(homePreferences, homeUsage, 5)");
    expect(utdHome).toContain("min-height: calc(100dvh - 176px)");
    expect(utdHome).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(utdHome).toContain(".mobileAnswerList > :first-child");
    expect(utdHub).not.toContain("diningHallStatus}<ChevronRight");
  });
});
