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

    expect(darkTheme).toContain("--paper: #0b0d12;");
    expect(page).toContain('resolved === "dark" ? "#0b0d12" : "#f5f7f4"');
    expect(appearance).toContain('dark: "#0b0d12"');
    expect(appearance).toContain('light: "#f5f7f4"');
    expect(darkTheme).toContain('[role="tablist"][aria-label="Calendar type"] button[aria-selected="true"]');
    expect(darkTheme).toContain("background: var(--green-soft) !important;");
  });
});
