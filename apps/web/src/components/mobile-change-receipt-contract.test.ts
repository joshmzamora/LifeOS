import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile change receipt presentation", () => {
  it("hides routine post-change Undo receipts without hiding every receipt", () => {
    const css = read("../app/mobile-todo-accessibility.css");

    expect(css).toContain(
      '.workspace > .change-receipt:has(> button:not(.change-receipt-close))',
    );
    expect(css).toContain("display: none !important;");
    expect(css).not.toContain('.workspace > .change-receipt {\n    display: none !important;');
  });
});
