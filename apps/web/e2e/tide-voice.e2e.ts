import type { Page } from "@playwright/test";
import { expect, openDockTab, openSettingsGroup, test } from "./fixtures";

/** Tide's sounds: only when asked for, only on its screen, and back after the app was away. What they sound like is measured by scripts/render-tide-sounds.mjs. */
type Spy = { contexts: AudioContext[]; notes: number };
const states = (page: Page) => page.evaluate(() => (window as unknown as Spy).contexts.map(({ state }) => state));
const notes = (page: Page) => page.evaluate(() => (window as unknown as Spy).notes);
const show = (page: Page, hidden: boolean) => page.evaluate((away) => {
  Object.defineProperty(document, "hidden", { configurable: true, value: away });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);

test.beforeEach(({ page }) => page.addInitScript(() => {
  const spy: Spy = { contexts: [], notes: 0 };
  Object.assign(window, spy);
  const live = window as unknown as Spy;
  window.AudioContext = class extends AudioContext { constructor(options?: AudioContextOptions) { super(options); live.contexts.push(this); } };
  const begin = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (when) { live.notes += 1; begin.call(this, when); };
  Object.defineProperty(navigator, "audioSession", { configurable: true, value: { type: "auto" } });
}));

test("stays silent until it is turned on, then plays only on Tide's screen", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await openDockTab(page, "Tide");
  await page.getByRole("button", { name: "Pet", exact: true }).click();
  expect(await states(page)).toEqual([]);
  await page.getByRole("button", { name: "Extras", exact: true }).click();
  await page.getByRole("switch", { name: /^Sounds/ }).click();
  await expect.poll(() => states(page)).toEqual(["running"]);
  expect(await page.evaluate(() => (navigator as unknown as { audioSession: { type: string } }).audioSession.type)).toBe("ambient");
  await page.getByRole("button", { name: "Close Extras" }).click();
  const before = await notes(page);
  await page.getByRole("button", { name: "Pet", exact: true }).click();
  expect(await notes(page)).toBeGreaterThan(before);

  await openDockTab(page, "Events");
  await expect.poll(() => states(page)).toEqual(["suspended"]);
  await openDockTab(page, "Tide");
  await expect.poll(() => states(page)).toEqual(["running"]);
  // Off again, from Settings this time.
  await page.goto("/?view=settings", { waitUntil: "networkidle" });
  await openSettingsGroup(page, "Customize the look");
  const row = page.getByRole("switch", { name: /^Tide’s sounds/ });
  await expect(row).toBeChecked();
  await row.click();
  await openDockTab(page, "Tide");
  await page.getByRole("button", { name: "Pet", exact: true }).click();
  expect(await states(page)).toEqual([]);
});

test("rests in the background, and the first touch after coming back starts afresh", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("lifeos.tide-sound.v1", "on"));
  await page.goto("/?view=tide", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Ball", exact: true }).click();
  await expect.poll(async () => (await states(page)).at(-1)).toBe("running");
  await show(page, true);
  await expect.poll(async () => (await states(page)).at(-1)).toBe("suspended");
  const quiet = await notes(page);
  await page.waitForTimeout(400);
  expect(await notes(page)).toBe(quiet);
  await show(page, false);
  await expect.poll(async () => (await states(page)).at(-1)).toBe("running");
  const count = (await states(page)).length;
  await page.getByRole("button", { name: "Pet", exact: true }).click();
  await expect.poll(() => states(page)).toEqual([...Array(count).fill("closed"), "running"]);
  await page.getByRole("button", { name: "Pet", exact: true }).click();
  expect(await states(page)).toHaveLength(count + 1);
});
