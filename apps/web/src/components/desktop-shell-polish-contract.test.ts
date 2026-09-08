import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("desktop LifeOS shell polish", () => {
  it("keeps More with the desktop primary navigation", () => {
    const navigationCss = read("./navigation-simple.module.css");
    const globalCss = read("../app/lifeos-ui.css");

    expect(navigationCss).toContain("@media (min-width: 900px)");
    expect(navigationCss).toContain('.item[data-view="more"]');
    expect(navigationCss).toContain("margin-top: 0;");
    expect(globalCss).toContain('.sidebar .nav-item[data-view="more"]');
    expect(globalCss).toContain("margin-top: 0 !important;");
  });

  it("uses a five-column UTD chooser on desktop without changing the phone breakpoint", () => {
    const utdCss = read("./utd-five-tab-hub.module.css");

    expect(utdCss).toContain("@media (min-width: 900px)");
    expect(utdCss).toContain("grid-template-columns: repeat(5, minmax(0, 1fr));");
    expect(utdCss).toContain("@media (max-width: 600px)");
  });
});
