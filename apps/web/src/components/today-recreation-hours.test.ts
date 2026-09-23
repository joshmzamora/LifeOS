import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("Today recreation hours", () => {
  it("mounts live Activity Center and Rec Center West hours in the four-part shell", () => {
    const page = read("../app/page.tsx");
    const app = read("./lifeos-app.tsx");
    const surface = read("./lifeos-four-part-shell-legacy.tsx");
    const cache = read("../lib/integrations/utd/client-view-cache.ts");

    expect(page).toContain("<LifeOSApp />");
    expect(app).toContain('<LifeOSFourPartShell embedded section="gym" />');
    expect(app).toContain('<LifeOSFourPartShell embedded section="utd" />');
    expect(surface).toContain("fetchClientViewSnapshot<CampusStatusResponse>");
    expect(cache).toContain('url: "/api/integrations/utd/campus-status"');
    expect(surface).toContain("campus?.recreation");
    expect(surface).toContain("rec\\s*center\\s*west");
    expect(surface).toContain("facility.hoursToday");
    expect(surface).not.toMatch(/Today · \d{1,2}:\d{2} [AP]M/);
  });

  it("does not add device safe-area padding inside the middle of the mobile Today feed", () => {
    const css = read("./today-recreation-hours.module.css");
    const mobile = css.slice(css.indexOf("@media (max-width: 720px)"));

    expect(mobile).toContain("padding: 18px 0 8px;");
    expect(mobile).not.toContain("safe-area-inset-bottom");
  });
});
