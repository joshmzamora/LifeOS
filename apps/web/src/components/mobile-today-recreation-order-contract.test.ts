import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile Today recreation ordering", () => {
  it("keeps recreation after Dining instead of falling into flex order zero", () => {
    const page = read("../app/page.tsx");
    const css = read("../app/mobile-today-recreation-order.css");

    expect(page).toContain('import "./mobile-today-recreation-order.css";');
    expect(css).toContain('[data-lifeos-today-recreation-host="true"]');
    expect(css).toContain("order: 4 !important;");
    expect(css).toContain('[data-lifeos-proactive-what-now-host="true"]');
    expect(css).toContain("order: 5 !important;");
  });
});
