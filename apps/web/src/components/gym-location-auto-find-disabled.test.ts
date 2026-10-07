import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("Gym location auto-find disabled", () => {
  it("keeps embedded UTD Gym location auto-open disabled explicitly", () => {
    const shell = read("./utd-hub.tsx");
    const campus = read("./utd-campus-panel.tsx");
    const embedded = read("./embedded-gym-surface.tsx");
    const gym = read("./gym-surface.tsx");
    expect(shell).toContain('<UtdCampusPanel part="gym" />');
    expect(campus).toContain("<EmbeddedGymSurface />");
    expect(embedded).toContain("locationSettingsEnabled={false}");
    expect(embedded).toContain("locationAutoOpenEnabled={false}");
    expect(gym).toContain("if (!locationAutoOpenEnabled || !location?.autoOpen || !navigator.geolocation) return;");
    expect(embedded).not.toContain("profileLocalStorage");
  });
});
