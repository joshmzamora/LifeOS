import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";
import { orderedDiningCategories } from "./utd-dining-panel";

describe("Dining Hall West instant mobile menu", () => {
  it("shows actual food stations before condiment-only stations without mutating the server order", () => {
    const categories = [
      { id: "condiments", name: "Grill Condiments", items: [] },
      { id: "grill", name: "Grill", items: [] },
      { id: "sauces", name: "Sauces", items: [] },
      { id: "pizza", name: "Pizza", items: [] },
    ];
    expect(orderedDiningCategories(categories).map((item) => item.id)).toEqual([
      "grill", "pizza", "condiments", "sauces",
    ]);
    expect(categories[0].id).toBe("condiments");
  });

  it("mounts Dining before live status and reads the day-specific cache during initial render", () => {
    const menu = readSource(import.meta.url, "./utd-dining-panel.tsx");
    const campus = readSource(import.meta.url, "./utd-campus-panel.tsx");
    const cache = readSource(import.meta.url, "../lib/integrations/utd/client-view-cache.ts");
    const hub = readSource(import.meta.url, "./utd-hub.tsx");

    expect(menu).toContain("useState<MenuResponse | null>(initialMenu)");
    expect(menu).toContain("DINING_MENU_STALE_MAX_AGE_MS");
    expect(menu).toContain("setMenu(saved)");
    expect(menu).toContain("force: Boolean(cached && !fresh)");
    expect(menu).not.toContain("loadingLocations || loading");
    expect(campus).toContain('part === "dining" ? []');
    expect(campus).toContain('location={diningHallWest}');
    expect(cache).toContain("diningMenuCache(DHW_LOCATION_ID, dallasDate())");
    expect(hub).not.toContain("const UtdCampusPanel = dynamic(");
  });

  it("keeps mobile controls readable, horizontally scrollable, and thumb-sized", () => {
    const css = readSource(import.meta.url, "../app/lifeos.css");
    expect(css).toContain(".unified-campus-view .dhw-panel { gap: 10px; animation: none; }");
    expect(css).toContain(".dhw-diet-filters { flex-wrap: nowrap; overflow-x: auto; }");
    expect(css).toContain("font-size: 16px; /* Prevent iOS Safari's focus zoom. */");
    expect(css).toContain(".unified-campus-view .dhw-item-list strong {");
  });
});
