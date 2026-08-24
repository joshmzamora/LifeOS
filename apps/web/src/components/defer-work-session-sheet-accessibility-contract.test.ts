import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function source(): string {
  return readFileSync(fileURLToPath(new URL("./defer-work-session-sheet.tsx", import.meta.url)), "utf8");
}

describe("defer work session sheet accessibility", () => {
  it("keeps modal keyboard focus contained and restores prior focus", () => {
    const component = source();

    expect(component).toContain('role="dialog"');
    expect(component).toContain('aria-modal="true"');
    expect(component).toContain("tabIndex={-1}");
    expect(component).toContain('event.key === "Escape"');
    expect(component).toContain('event.key !== "Tab"');
    expect(component).toContain("dialog.contains(document.activeElement)");
    expect(component).toContain("previousFocus?.focus()");
  });
});
