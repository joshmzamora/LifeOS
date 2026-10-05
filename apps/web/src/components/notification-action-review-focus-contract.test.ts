import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

function source(): string {
  return readSource(import.meta.url, "./notification-action-review.tsx");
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
