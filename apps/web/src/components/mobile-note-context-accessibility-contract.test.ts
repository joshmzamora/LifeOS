import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile note context accessibility", () => {
  it("keeps note suggestion actions at the mobile touch-target floor", () => {
    const css = read("./note-context-approval.module.css");
    const mobileRule = css.match(/@media \(max-width: 720px\)[\s\S]*?\.copy button \{([\s\S]*?)\n  \}/)?.[1];

    expect(mobileRule).toBeDefined();
    expect(mobileRule).toContain("min-height: 44px;");
    expect(mobileRule).not.toContain("min-height: 42px;");
  });
});
