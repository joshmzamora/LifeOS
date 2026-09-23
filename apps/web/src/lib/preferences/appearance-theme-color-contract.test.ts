import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("appearance theme color contract", () => {
  it("keeps browser chrome aligned with the current light and dark paper colors", () => {
    const appearance = read("./appearance.ts");
    const page = read("../../app/page.tsx");
    const layout = read("../../app/layout.tsx");
    const darkTheme = read("../../app/dark-theme.css");

    expect(darkTheme).toContain("--paper: #f4f4f1;");
    expect(darkTheme).toContain("--paper: #0b0b0d;");
    expect(layout).toContain('resolved === "dark" ? "#0b0b0d" : "#f4f4f1"');
    expect(layout).toContain('id="lifeos-appearance-init"');
    expect(layout).toContain('strategy="beforeInteractive"');
    expect(page).not.toContain("APPEARANCE_INIT");
    expect(appearance).toContain('dark: "#0b0b0d"');
    expect(appearance).toContain('light: "#f4f4f1"');
    expect(layout).toContain('<meta name="theme-color" content="#0b0b0d" />');
    expect(layout).not.toContain('themeColor: "#000000"');
  });

  it("does not let the theme layer own primary navigation state", () => {
    const darkTheme = read("../../app/dark-theme.css");

    const sharedThemeSection = darkTheme.slice(0, darkTheme.indexOf("/* Desktop appearance polish"));
    expect(sharedThemeSection).not.toContain('.nav-item[data-active="true"]');
    expect(darkTheme).toContain('.sidebar .nav-item[data-active="true"]');
  });
});
