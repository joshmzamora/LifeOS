import { expect, it } from "vitest";
import { GUIDE, TOUR, isInDemo } from "./front-door-demo";

it("tells a computer where the screens outside the bar are", () => {
  // Profiles lists them on a phone only; a computer has them in the sidebar. Home is a computer's screen.
  for (const tab of TOUR.filter((key) => !isInDemo(key) && key !== "home")) expect(GUIDE[tab], tab).toContain("from the sidebar on a computer");
});
