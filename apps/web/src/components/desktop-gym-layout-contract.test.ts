import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("desktop Gym layout", () => {
  it("keeps desktop geometry in the single stylesheet", () => {
    const wrapper = read("./embedded-gym-surface.tsx");
    const gym = read("./gym-surface.tsx");

    expect(wrapper).toContain("gymSurfaceDesktopStyles as desktopStyles");
    expect(wrapper).toContain("desktopStyles.desktopGym");
    expect(gym).toContain('<h1 className="lifeos-page-title">');
    expect(gym).toContain('<div className={styles.mainScroll}>');
  });
});
