import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile UTD accessibility", () => {
  it("keeps the current UTD shell and feature controls touch-safe", () => {
    const mobile = read("../app/mobile-first.css");
    const hub = read("./utd-hub.module.css");
    const shell = read("./utd-campus-panel.tsx");

    expect(hub).toContain(".card:focus-visible");
    expect(hub).toContain("min-height: 46px;");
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
