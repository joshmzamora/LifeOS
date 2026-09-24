import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile change receipt presentation", () => {
  it("does not render the retired success/undo receipt UI", () => {
    const app = read("./lifeos-app.tsx");

    expect(app).not.toContain('className="change-receipt"');
    expect(app).not.toContain("undoLastChange");
    expect(app).not.toContain("Undoing…");
  });
});
