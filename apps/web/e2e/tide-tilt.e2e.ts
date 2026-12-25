import type { Page } from "@playwright/test";
import { expect, openDockTab, test } from "./fixtures";

/**
 * Tide's water with a simulated iPhone sensor. Which way is down is tested in lib/suite/tide-tilt.test.ts; these
 * check when Pod asks, when it listens, and that the picture really turns.
 */
type Phone = { listening: number; asked: number };
const G = 9.80665;

/** An iPhone that asks once, or says no, and reports Apple's values: where gravity points. */
async function sensor(page: Page, answer: "granted" | "denied") {
  await page.addInitScript((says) => {
    Object.defineProperty(window, "orientation", { configurable: true, writable: true, value: 0 });
    const phone = { listening: 0, asked: 0 };
    Object.assign(window, { phone });
    Object.defineProperty(navigator, "vendor", { configurable: true, value: "Apple Computer, Inc." });
    let known: string | null = null;
    Object.assign(DeviceMotionEvent, { requestPermission: async () => {
      if (!known) { if (!navigator.userActivation?.isActive) throw new DOMException("needs a tap", "NotAllowedError"); phone.asked += 1; known = says; }
      return known;
    } });
    const { addEventListener, removeEventListener } = window;
    window.addEventListener = function (this: Window, type: string, ...rest: unknown[]) { if (type === "devicemotion") phone.listening += 1; return (addEventListener as (...all: unknown[]) => void).call(this ?? window, type, ...rest); } as typeof addEventListener;
    window.removeEventListener = function (this: Window, type: string, ...rest: unknown[]) { if (type === "devicemotion") phone.listening = 0; return (removeEventListener as (...all: unknown[]) => void).call(this ?? window, type, ...rest); } as typeof removeEventListener;
  }, answer);
}
const phone = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { phone: Phone }).phone }));
/** Holds the phone turned clockwise by this much for a while. */
const hold = (page: Page, turned: number, ms: number) => page.evaluate(async ([x, y, length]) => {
  const until = performance.now() + length;
  while (performance.now() < until) {
    window.dispatchEvent(Object.assign(new Event("devicemotion"), { accelerationIncludingGravity: { x, y, z: 0 }, acceleration: { x: 0, y: 0, z: 0 } }));
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
}, [G * Math.sin(turned * Math.PI / 180), -G * Math.cos(turned * Math.PI / 180), ms]);
const extras = (page: Page) => page.getByRole("button", { name: "Extras", exact: true }).click();
const tilt = (page: Page) => page.getByRole("switch", { name: /^Tilt the water/ });

/** How bright the water is near its top left and top right corners. */
async function corners(page: Page): Promise<[number, number]> {
  const shot = (await page.locator(".tide-water").screenshot()).toString("base64");
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const mean = (x: number) => { const { data: dots } = context.getImageData(x, image.height * .2, image.width * .08, image.height * .1); let sum = 0; for (let i = 0; i < dots.length; i += 4) sum += dots[i] + dots[i + 1] + dots[i + 2]; return sum / dots.length; };
    return [mean(0), mean(image.width * .92)];
  }, shot) as Promise<[number, number]>;
}

test("asks from the switch, once, and listens only while Tide is in front", async ({ page }) => {
  await sensor(page, "granted");
  await page.goto("/", { waitUntil: "networkidle" });
  await openDockTab(page, "Tide");
  await page.getByRole("button", { name: "Pet", exact: true }).click();
  expect(await phone(page)).toEqual({ listening: 0, asked: 0 });
  await extras(page);
  await tilt(page).click();
  await expect(tilt(page)).toBeChecked();
  await expect.poll(() => phone(page)).toEqual({ listening: 1, asked: 1 });
  await openDockTab(page, "Events");
  await expect.poll(async () => (await phone(page)).listening).toBe(0);
  await openDockTab(page, "Tide");
  await expect.poll(() => phone(page)).toEqual({ listening: 1, asked: 1 });
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, value: true }); document.dispatchEvent(new Event("visibilitychange")); });
  await expect.poll(async () => (await phone(page)).listening).toBe(0);
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, value: false }); document.dispatchEvent(new Event("visibilitychange")); });
  await expect.poll(async () => (await phone(page)).listening).toBe(1);
  // With less motion there is nothing to tilt.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(tilt(page)).toHaveCount(0);
  await expect.poll(async () => (await phone(page)).listening).toBe(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  // After a new launch the choice is kept, and the first tap there is enough.
  await page.goto("/?view=tide", { waitUntil: "networkidle" });
  expect((await phone(page)).asked).toBe(0);
  await page.getByRole("button", { name: "Pet", exact: true }).click();
  await expect.poll(() => phone(page)).toEqual({ listening: 1, asked: 1 });
});

test("a no changes nothing and says so", async ({ page }) => {
  await sensor(page, "denied");
  await page.goto("/?view=tide", { waitUntil: "networkidle" });
  await extras(page);
  await tilt(page).click();
  await expect(page.getByText("Your phone didn’t allow motion")).toBeVisible();
  await expect(tilt(page)).not.toBeChecked();
  await page.getByRole("button", { name: "Pet", exact: true }).click();
  expect(await phone(page)).toEqual({ listening: 0, asked: 1 });
});

test("the water stays level: tipped to the right, it is brighter on the left", async ({ page }) => {
  await sensor(page, "granted");
  await page.addInitScript(() => localStorage.setItem("lifeos.tide-tilt.v1", "on"));
  await page.goto("/?view=tide", { waitUntil: "networkidle" });
  test.skip(await page.evaluate(() => !document.createElement("canvas").getContext("webgl2")), "No WebGL here");
  await expect(page.locator(".tide-water > canvas[data-ready]")).toHaveCount(2, { timeout: 20_000 });
  await page.getByRole("button", { name: "Pet", exact: true }).click();
  const lean = async (turned: number) => { await hold(page, turned, 3_500); const [left, right] = await corners(page); return left - right; };
  const [toRight, upright, toLeft] = [await lean(30), await lean(0), await lean(-30)];
  // The left of the screen is now up on the wall: nearer to the surface, so brighter.
  expect(toRight).toBeGreaterThan(upright + 4);
  expect(toLeft).toBeLessThan(upright - 4);
  // Turned a quarter to the left and held level there, the screen is upright again.
  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => { (window as { orientation?: number }).orientation = 90; });
  const wide = [await lean(-90), await lean(-60), await lean(-120)];
  expect(wide[1]).toBeGreaterThan(wide[0] + 4);
  expect(wide[2]).toBeLessThan(wide[0] - 4);
});
