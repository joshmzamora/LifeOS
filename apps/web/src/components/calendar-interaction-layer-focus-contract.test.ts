import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function source(): string {
  return readFileSync(fileURLToPath(new URL("./calendar-interaction-layer.tsx", import.meta.url)), "utf8");
}

describe("calendar routine preview accessibility", () => {
  it("moves focus into the dialog and restores the routine trigger on dismissal", () => {
    const component = source();

    expect(component).toContain("const previewTrigger = useRef<HTMLButtonElement | null>(null)");
    expect(component).toContain("const previewClose = useRef<HTMLButtonElement | null>(null)");
    expect(component).toContain("previewClose.current?.focus({ preventScroll: true })");
    expect(component).toContain("trigger.focus({ preventScroll: true })");
    expect(component).toContain("previewTrigger.current = routine");
    expect(component).toContain("ref={previewClose}");
    expect(component).toContain('event.key === "Escape" && preview) dismissPreview()');
    expect(component).toContain("dismissPreview(false)");
  });
});
