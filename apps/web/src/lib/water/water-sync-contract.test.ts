import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("water personal state sync", () => {
  it("registers water through the client, hydration bridge, API, and durable storage", () => {
    const client = read("../storage/personal-state-client.ts");
    const bridge = read("../../components/workspace-personal-state-sync.tsx");
    const route = read("../../app/api/personal-state/[namespace]/route.ts");
    const worker = read("../../worker/lifeos-user-with-personal-state.ts");

    expect(client).toContain('["gym", "water", "academics", "preferences"]');
    expect(bridge).toContain('water: "lifeos.water.v1"');
    expect(bridge).toContain('if (namespace === "water") return loadWaterState();');
    expect(route).toContain('["gym", "water", "academics", "preferences"]');
    expect(worker).toContain('water: 1_000_000');
    expect(worker).toContain('CREATE TABLE IF NOT EXISTS water_state');
    expect(worker).toContain('if (namespace === "water")');
  });

  it("keeps the legacy personal_state check intact while water uses its own table", () => {
    const worker = read("../../worker/lifeos-user-with-personal-state.ts");

    expect(worker).toContain("CHECK (namespace IN ('gym', 'academics', 'preferences'))");
    expect(worker).toContain("CHECK (namespace = 'water')");
  });
});
