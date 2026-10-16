import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (path: string) => readSource(import.meta.url, path);

// Contracts follow the current feature owners after component extraction.
function readLifeosAppSource(): string {
  return [
    "./lifeos-app.tsx",
    "./lifeos-workspace-views.tsx",
    "./lifeos-navigation-shell.tsx",
    "./lifeos-more-view.tsx",
    "../lib/hooks/use-app-navigation.ts",
  ].map(read).join("\n");
}

describe("desktop LifeOS style ownership", () => {
  it("keeps navigation, campus, and task surfaces in the canonical stylesheet", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain('.navigation-simple_item[data-view="more"]');
    expect(css).toContain('.sidebar .nav-item[data-view="more"]');
    expect(css).toContain(".utd-hub_grid {");
    expect(css).toContain("overflow-x: auto;");
    expect(css).toContain(".simple-todo-view_section {");
  });

  it("supports both desktop themes with shared surface tokens", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain("--paper: #f4f4f1;");
    expect(css).toContain("--paper: #0b0b0d;");
    expect(css).toContain("background: var(--surface-raised);");
    expect(css).toContain(".navigation-simple_selection {");
  });

  it("imports one stylesheet without retired style layers", () => {
    const layout = read("../app/layout.tsx");
    const page = read("../app/page.tsx");
    expect(layout).toContain('import "./lifeos.css";');
    expect(page).not.toContain("desktop-web.css");
    expect(page).not.toContain("mobile-first.css");
  });

  it("retains the live destinations and removes Today", () => {
    const navigation = read("./navigation.tsx");
    const app = readLifeosAppSource();
    expect(navigation).toContain('{ id: "week", label: "Calendar"');
    expect(navigation).toContain('{ id: "utd", label: "UTD"');
    expect(navigation).not.toContain('{ id: "today"');
    expect(app).toContain("<UtdHub />");
  });
});
