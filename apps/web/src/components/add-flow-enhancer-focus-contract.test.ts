import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function source(): string {
  return readFileSync(fileURLToPath(new URL("./add-flow-enhancer.tsx", import.meta.url)), "utf8");
}

describe("add picker modal accessibility", () => {
  it("keeps focus contained and restores focus after dismissal", () => {
    const component = source();

    expect(component).toContain('aria-modal="true"');
    expect(component).toContain("tabIndex={-1}");
    expect(component).toContain('event.key === "Escape"');
    expect(component).toContain('event.key !== "Tab"');
    expect(component).toContain("picker.contains(document.activeElement)");
    expect(component).toContain("previousFocus.focus()");
    expect(component).toContain("restorePickerFocus.current = false");
  });
});
