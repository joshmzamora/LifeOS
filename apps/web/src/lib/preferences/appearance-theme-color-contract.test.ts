import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("appearance theme color contract", () => {
  it("keeps browser chrome aligned with the current light and dark paper colors", () => {
    const appearance = read("./appearance.ts");
    const page = read("../../app/page.tsx");
    const layout = read("../../app/layout.tsx");
    expect(layout).toContain('resolved === "dark" ? "#0b0b0d" : "#f2f3f6"');
    // next/script runs it only once the app's code is there, long after the first paint.
    expect(layout).toMatch(/<head>[\s\S]*<script id="lifeos-init" dangerouslySetInnerHTML[\s\S]*<\/head>/);
    expect(layout).not.toContain("next/script\"");
    expect(page).not.toContain("APPEARANCE_INIT");
    expect(appearance).toContain('dark: "#0b0b0d"');
    expect(appearance).toContain('light: "#f2f3f6"');
    expect(layout).toContain('<meta name="theme-color" content="#0b0b0d" />');
    expect(layout).not.toContain('themeColor: "#000000"');
  });
});
