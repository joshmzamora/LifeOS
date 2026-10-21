import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

// Contracts follow the current feature owners after component extraction.
function readUtdCampusPanelSource(): string {
  return [
    "./utd-campus-panel.tsx",
    "./utd-dining-panel.tsx",
    "./utd-gym-panel.tsx",
    "./utd-hours-panel.tsx",
  ].map(read).join("\n");
}

describe("mobile UTD accessibility", () => {
  it("keeps the current UTD shell and feature controls touch-safe", () => {
    const mobile = read("../app/styles/mobile.css");
    const hub = read("../app/styles/product.css");
    const shell = readUtdCampusPanelSource();

    expect(hub).toContain(".utd-hub_content {");
    expect(hub).not.toContain(".utd-hub_grid");
    expect(hub).not.toContain(".utd-hub_card");
    expect(mobile).not.toContain("scroll-snap-type: x mandatory;");
    expect(mobile).toContain("grid-auto-flow: row !important;");
    expect(mobile).toContain("grid-template-columns: minmax(0, 1fr);");
    expect(mobile).toContain("overflow: visible;");
    expect(mobile).toContain(".unified-campus-view .dhw-category-heading");
    expect(mobile).toContain("min-height: 48px;");
    expect(shell).toContain('aria-label="UTD hours summary"');
    expect(shell).toContain('aria-label="Dining Hall West status"');
  });
});
