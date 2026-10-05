import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile Gym accessibility", () => {
  it("keeps the Progress unit switch at the mobile touch-target floor", () => {
    const page = read("../app/page.tsx");
    const css = read("../app/gym-presentation.css");

    expect(page).toContain('import "./gym-presentation.css";');
    expect(css).toContain('[class*="gym-surface_unitSwitch"] button');
    expect(css).toContain("min-height: 44px !important;");
  });
});
