import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("To Do add behavior", () => {
  it("opens the task editor directly without an add-kind picker", () => {
    const page = read("../app/page.tsx");
    const surface = read("./todo-surface.tsx");

    expect(page).not.toContain("TodoAddKindPickerBridge");
    expect(page).not.toContain("todo-add-kind-picker-bridge");
    expect(surface).toContain('initialKind="task"');
    expect(surface).toContain("onAdd={openAdd}");
  });
});
