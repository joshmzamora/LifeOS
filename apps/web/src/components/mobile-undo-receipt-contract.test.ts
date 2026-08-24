import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile undo receipt visibility", () => {
  it("does not hide generic undoable change receipts on phones", () => {
    const css = read("../app/mobile-todo-accessibility.css");

    expect(css).not.toContain('.workspace > .change-receipt:has(> button:not(.change-receipt-close))');
  });
});
