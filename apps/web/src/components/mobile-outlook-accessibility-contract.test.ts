import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile Outlook accessibility", () => {
  it("keeps Outlook actions and toast dismissal at the mobile touch-target floor", () => {
    const css = read("./outlook-calendar-integration.module.css");
    const mobileBlock = css.match(/@media \(max-width: 720px\) \{([\s\S]*?)\n\}\n\n@media \(prefers-reduced-motion: reduce\)/)?.[1];
    const actionRule = mobileBlock?.match(/\.actions button,([\s\S]*?)\.mailInboxActions button \{([\s\S]*?)\n  \}/)?.[2];
    const toastRule = mobileBlock?.match(/\.toast button \{([\s\S]*?)\n  \}/)?.[1];

    expect(actionRule).toBeDefined();
    expect(actionRule).toContain("min-height: 44px;");
    expect(toastRule).toBeDefined();
    expect(toastRule).toContain("width: 44px;");
    expect(toastRule).toContain("height: 44px;");
  });
});
