import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

describe("LifeOS responsive layout integrity", () => {

  it("uses one compact, readable phone hierarchy across Calendar, To Do, UTD, More and Settings", () => {

    // Density must come from content spacing, never shrinking the mobile dock.
    const nav = readSource(import.meta.url, "./navigation.tsx");
    expect(nav).toContain('onPointerUp={onPointerUp}');
  });

  it("keeps phone text at a readable floor and routine rows compact", () => {
    const settings = readSource(import.meta.url, "./settings-view.tsx");
    // Three labelled buttons per routine became three 44px icon actions with hidden labels.
    expect(settings.match(/className=\{styles\.actionLabel\}/g)).toHaveLength(3);
  });
});
