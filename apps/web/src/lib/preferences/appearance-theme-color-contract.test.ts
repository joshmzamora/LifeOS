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

    expect(darkTheme).toContain("--paper: #f7f7f5;");
    expect(page).toContain('resolved === "dark" ? "#000000" : "#f7f7f5"');
    expect(appearance).toContain('dark: "#000000"');
    expect(appearance).toContain('light: "#f7f7f5"');
  });
});
