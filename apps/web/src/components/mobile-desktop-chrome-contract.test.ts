import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile desktop chrome add routing", () => {
  it("routes To Do directly from the active core view even before the TodoSurface marker syncs", () => {
    const source = read("./mobile-desktop-chrome.tsx");

    expect(source).toContain(
      'root.dataset.lifeosTodoView === "true" || root.dataset.lifeosActiveView === "todo"',
    );
    expect(source).toContain('document.querySelector<HTMLButtonElement>("[data-todo-add=\'true\']")?.click();');
  });

  it("routes Calendar directly to its selected-day event action", () => {
    const source = read("./mobile-desktop-chrome.tsx");

    expect(source).toContain('root.dataset.lifeosActiveView === "week"');
    expect(source).toContain(
      'document.querySelector<HTMLButtonElement>(\'[data-week-calendar="true"] button[aria-label^="Add on "]\')?.click();',
    );
  });
});
