import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("appearance theme color contract", () => {
  it("keeps browser chrome aligned with the current light and dark paper colors", () => {
    const appearance = read("./appearance.ts");
    const page = read("../../app/page.tsx");
    const layout = read("../../app/layout.tsx");
    const darkTheme = read("../../app/lifeos.css");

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
    const darkTheme = read("../../app/lifeos.css");

    expect(darkTheme).toContain('html[data-lifeos-desktop-web="true"][data-lifeos-theme="light"]');
    expect(darkTheme).toContain('html[data-lifeos-desktop-web="true"][data-lifeos-theme="dark"]');
    expect(darkTheme).toContain('.sidebar .nav-item[data-active="true"]');
    expect(darkTheme).toContain('--lifeos-segment-selected: var(--surface-raised);');
  });
});
