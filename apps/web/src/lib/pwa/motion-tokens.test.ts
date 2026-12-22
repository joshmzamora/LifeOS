// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { motionToken } from "./motion-tokens";

afterEach(() => document.documentElement.removeAttribute("style"));

it("reads a speed as written and as the build shortens it", () => {
  const { style } = document.documentElement;
  style.setProperty("--t-sheet", "380ms");
  style.setProperty("--ease", "steps(2)");
  expect(motionToken("--t-sheet")).toEqual({ duration: 380, easing: "steps(2)" });
  style.setProperty("--t-sheet", ".38s");
  expect(motionToken("--t-sheet").duration).toBe(380);
});
