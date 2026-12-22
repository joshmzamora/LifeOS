// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { motionToken, onStillChange, prefersStill } from "./motion-tokens";

afterEach(() => { document.documentElement.removeAttribute("style"); delete document.documentElement.dataset.lifeosMotion; vi.unstubAllGlobals(); });

it("reads a speed as written and as the build shortens it", () => {
  const { style } = document.documentElement;
  style.setProperty("--t-sheet", "380ms");
  style.setProperty("--ease", "steps(2)");
  expect(motionToken("--t-sheet")).toEqual({ duration: 380, easing: "steps(2)" });
  style.setProperty("--t-sheet", ".38s");
  expect(motionToken("--t-sheet").duration).toBe(380);
});

it("uses the plain curve where linear() is unknown, because animate() throws on it", () => {
  const { style } = document.documentElement;
  style.setProperty("--spring", "linear(0, 1.1, 1)");
  style.setProperty("--ease", "ease-in");
  vi.stubGlobal("CSS", { supports: (_: string, value: string) => !value.startsWith("linear(") });
  expect(motionToken("--t-spring", "--spring").easing).toBe("ease-in");
});

it("counts Motion: Off as asking for stillness, and says when it changes", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
  const changed = vi.fn();
  const stop = onStillChange(changed);
  expect(prefersStill()).toBe(false);
  document.documentElement.dataset.lifeosMotion = "off";
  await Promise.resolve();
  expect(prefersStill()).toBe(true);
  expect(changed).toHaveBeenCalledOnce();
  stop();
});
