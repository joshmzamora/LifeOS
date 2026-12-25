import { existsSync, readFileSync, statSync } from "node:fs";
import { expect, it } from "vitest";
import { ORCA_STAGES } from "./orca";
import { tideRoomModel } from "./tide-room";

const file = (path: string) => new URL(`../../../public${path}`, import.meta.url);

it("has a model for every stage of growth, still small enough for a phone connection", () => {
  for (const { id } of ORCA_STAGES) {
    expect(existsSync(file(tideRoomModel(id))), id).toBe(true);
    expect(statSync(file(tideRoomModel(id))).size).toBeLessThan(1_500_000);
    // An uncompressed zip that starts with the scene: anything else doesn't open in Apple's viewer.
    const start = readFileSync(file(tideRoomModel(id)));
    expect(start.readUInt32LE(0)).toBe(0x04034b50);
    expect(start.readUInt16LE(8)).toBe(0);
    expect(start.subarray(30, 30 + start.readUInt16LE(26)).toString()).toBe("tide.usdc");
  }
  expect(readFileSync(file("/lab/index.html"), "utf8")).toContain(tideRoomModel("calf"));
});
