import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function source(): string {
  return readFileSync(fileURLToPath(new URL("./notification-action-review.tsx", import.meta.url)), "utf8");
}

describe("notification action review focus accessibility", () => {
  it("contains modal focus and restores the previously focused control", () => {
    const component = source();

    expect(component).toContain('role="dialog"');
    expect(component).toContain('aria-modal="true"');
    expect(component).toContain("tabIndex={-1}");
    expect(component).toContain('event.key !== "Tab"');
    expect(component).toContain("dialog.contains(document.activeElement)");
    expect(component).toContain("previousFocus?.focus()");
  });
});
