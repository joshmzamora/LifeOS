import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

// Contracts follow the current feature owners after component extraction.
function readUtdCampusPanelSource(): string {
  return [
    "./utd-campus-panel.tsx",
    "./utd-dining-panel.tsx",
    "./utd-gym-panel.tsx",
    "./utd-hours-panel.tsx",
  ].map(read).join("\n");
}

function readGymSurfaceSource(): string {
  return [
    "./gym-surface.tsx",
    "../lib/gym/use-gym-runtime.ts",
  ].map(read).join("\n");
}

describe("Gym location auto-find disabled", () => {
  it("keeps embedded UTD Gym location auto-open disabled explicitly", () => {
    const shell = read("./utd-hub.tsx");
    const campus = readUtdCampusPanelSource();
    const embedded = read("./embedded-gym-surface.tsx");
    const gym = readGymSurfaceSource();
    expect(shell).toContain('<UtdCampusPanel part="gym" />');
    expect(campus).toContain("<EmbeddedGymSurface />");
    expect(embedded).toContain("locationSettingsEnabled={false}");
    expect(embedded).toContain("locationAutoOpenEnabled={false}");
    expect(gym).toContain("if (!locationAutoOpenEnabled || !location?.autoOpen || !navigator.geolocation) return;");
    expect(embedded).not.toContain("profileLocalStorage");
  });
});
