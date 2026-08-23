import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("appearance theme color contract", () => {
  it("keeps the dark browser chrome color aligned with the dark paper color", () => {
    const appearance = read("./appearance.ts");
    const page = read("../../app/page.tsx");
    const darkTheme = read("../../app/dark-theme.css");

    expect(darkTheme).toContain("--paper: #151917;");
    expect(page).toContain('resolved === "dark" ? "#151917" : "#f4f1e8"');
    expect(appearance).toContain('applied === "dark" ? "#151917" : "#f4f1e8"');
  });
});
