import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { APPLE_STARTUP_IMAGES } from "../src/app/apple-startup-images";
import { ICON_COLOR_IDS } from "../src/lib/brand/mark";
import { expect, savePreferences, test } from "./fixtures";

/**
 * The installed app's opening, frame by frame. The frames don't depend on how fast this machine is: the
 * opening is stretched to ten minutes, stopped, and moved by hand to each moment.
 */
const LENGTH = 600_000;
const splash = ".lifeos-launch-screen";

async function installed(page: Page) {
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
}

const pixels = (png: Buffer) => `data:image/png;base64,${png.toString("base64")}`;
/** Average difference per color channel, 0 to 255, and the share of pixels that are clearly different. */
function compare(page: Page, left: Buffer, right: Buffer) {
  return page.evaluate(async (sources) => {
    const [a, b] = await Promise.all(sources.map(async (source) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      return { size: `${image.width}x${image.height}`, data: context.getImageData(0, 0, image.width, image.height).data };
    }));
    if (a.size !== b.size) throw new Error(`${a.size} is not ${b.size}`);
    let sum = 0;
    let off = 0;
    for (let at = 0; at < a.data.length; at += 4) {
      const [red, green, blue] = [0, 1, 2].map((channel) => Math.abs(a.data[at + channel] - b.data[at + channel]));
      sum += red + green + blue;
      if (Math.max(red, green, blue) > 40) off += 1;
    }
    return { mean: sum / (a.data.length * .75), off: off / (a.data.length / 4) };
  }, [pixels(left), pixels(right)]);
}

for (const theme of ["light", "dark"]) {
  test(`the opening is one movement: the word never comes back and the app never jumps (${theme})`, async ({ page, context }) => {
    await installed(page);
    await page.setViewportSize({ width: 402, height: 874 });
    await page.addInitScript(({ theme, length }) => {
      localStorage.setItem("lifeos.profile-state.josh.v1:lifeos.appearance.v1", theme);
      // The page's own <html> replaces the one that is there now.
      new MutationObserver(() => document.documentElement?.style.setProperty("--t-launch", `${length}ms`)).observe(document, { childList: true });
    }, { theme, length: LENGTH });
    const compareIn = await context.newPage();
    await page.goto("/");
    await expect(page.locator(`${splash}[data-opening]`)).toBeVisible();
    // What the app itself is still doing underneath belongs to no moment of the opening.
    await expect(page.locator(".events-skeleton")).toHaveCount(0);

    const at = async (share: number) => {
      await page.evaluate(async (time) => {
        for (const animation of document.getAnimations()) {
          const target = (animation.effect as KeyframeEffect).target!;
          if (target.closest(".lifeos-launch-screen")) { animation.pause(); animation.currentTime = time; }
        }
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }, Math.min(share, .9999) * LENGTH); // At the very end it would be over and gone.
      return page.screenshot({ scale: "css" });
    };
    const steps = Array.from({ length: 41 }, (_, step) => step / 40);
    await at(1);
    await page.waitForTimeout(1_000);
    const app = await at(1);
    const first = await at(0);
    const frames: Array<{ share: number; fromFirst: number; fromApp: number }> = [];
    for (const share of steps) {
      const frame = await at(share);
      frames.push({ share, fromFirst: (await compare(compareIn, frame, first)).mean, fromApp: (await compare(compareIn, frame, app)).mean });
    }
    const list = JSON.stringify(frames.map((frame) => Object.values(frame).map((value) => +value.toFixed(2))));

    // It starts still, and once the word has moved it is never at rest in its place again.
    const crouched = frames.filter(({ share }) => share >= .1);
    expect(Math.min(...crouched.map(({ fromFirst }) => fromFirst)), list).toBeGreaterThan(1);
    // From the moment the app shows, every frame is closer to it than the one before: nothing on it
    // appears, leaves or moves, and no step is a cut.
    const showing = frames.filter(({ share }) => share >= .66);
    showing.slice(1).forEach(({ share, fromApp }, index) => {
      expect(fromApp, `${share} ${list}`).toBeLessThanOrEqual(showing[index].fromApp + .3);
      expect(showing[index].fromApp - fromApp, `${share} ${list}`).toBeLessThan(showing[0].fromApp * .3);
    });
    expect(frames.at(-1)!.fromApp).toBeLessThan(.1);

    // Taps go to the app as soon as it can be seen, and not before.
    const touched = () => page.evaluate(() => Boolean(document.elementFromPoint(201, 800)?.closest(".lifeos-launch-screen")));
    await at(.6);
    expect(await touched()).toBe(true);
    await at(.75);
    expect(await touched()).toBe(false);
  });
}

test("the first frame is the launch image, on every iPhone and in every icon's color", async ({ browser, baseURL }) => {
  const others = await browser.newPage();
  for (const [index, { file }] of APPLE_STARTUP_IMAGES.entries()) {
    const [width, height, ratio] = file.match(/\d+/g)!.map(Number);
    const context = await browser.newContext({ baseURL, viewport: { width, height }, deviceScaleFactor: ratio, isMobile: true, hasTouch: true, serviceWorkers: "block", colorScheme: index % 2 ? "dark" : "light" });
    const page = await context.newPage();
    await installed(page);
    // Without the app's code it waits, as it does on a slow start.
    await page.route(/_next\/static\/.*\.js/, (route) => route.abort());
    const color = ICON_COLOR_IDS[index % ICON_COLOR_IDS.length];
    await page.goto(`/?icon=${color}-word`, { waitUntil: "load" });
    const { off } = await compare(others, await page.screenshot(), readFileSync(join(__dirname, `../public/launch/${color}-${file}`)));
    expect(off, `${color} ${file}`).toBeLessThan(.0005);
    await page.waitForTimeout(300);
    expect((await compare(others, await page.screenshot(), await page.screenshot())).mean, "it stands still").toBe(0);
    await context.close();
  }
  await others.close();
});

test("a reload never shows the word again, and the head keeps the icon's launch images", async ({ page }) => {
  await installed(page);
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { seen: string[] }).seen = seen;
    const look = () => {
      const mark = document.querySelector(".launch-mark");
      if (mark) seen.push(getComputedStyle(mark).visibility);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  const seen = () => page.evaluate(() => [...new Set((window as unknown as { seen: string[] }).seen)]);
  await page.goto("/?icon=sunday-word");
  await expect(page.locator(splash)).toHaveCount(0);
  expect(await seen()).toEqual(["visible"]);
  const images = await page.locator('link[rel="apple-touch-startup-image"]').evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href));
  expect(images.length).toBe(APPLE_STARTUP_IMAGES.length);
  expect(images.every((href) => href.includes("/launch/sunday-"))).toBe(true);
  await page.reload();
  await expect(page.locator(splash)).toHaveCount(0);
  expect((await seen()).filter((visibility) => visibility !== "hidden")).toEqual([]);
});

test("a first screen that loads late is up before it is uncovered", async ({ page }) => {
  await installed(page);
  await savePreferences(page, { startTab: "gym" });
  await page.route(/_next\/static\/.*\.js/, async (route) => { await new Promise((resolve) => setTimeout(resolve, 400)); await route.continue(); });
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.locator(`${splash}[data-opening]`)).toBeVisible();
  expect(await page.locator(".workspace").innerText()).toContain("Gym");
});

test("reduced motion goes straight to the app", async ({ page }) => {
  await installed(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => new MutationObserver(() => {
    if (document.querySelector("[data-opening]")) document.documentElement.dataset.sawOpening = "";
  }).observe(document, { subtree: true, attributes: true }));
  await page.goto("/");
  await expect(page.locator(splash)).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-saw-opening");
});

test("a photo on its way shows no icon in its place, and one that fails does", async ({ page }) => {
  const start = new Date(Date.now() + 3_600_000).toISOString();
  const event = (name: string) => ({ externalId: `e2e:${name}`, title: `E2E ${name} concert`, start, end: new Date(Date.now() + 7_200_000).toISOString(), allDay: false, location: "Student Union", description: "Live music", url: "https://example.com/", sourceIds: ["visit-dallas"], ingestionSource: "official", image: `https://photos.example.com/${name}.png`, cost: "Free", miles: 2, tags: ["Music"] });
  await page.route("**/api/events/dallas", (route) => route.fulfill({ json: { events: [event("photo")], fetchedAt: new Date().toISOString(), sources: [] } }));
  let answer = () => {};
  const waiting = new Promise<void>((resolve) => { answer = resolve; });
  await page.route("https://photos.example.com/**", async (route) => { await waiting; await route.abort(); });
  await page.goto("/");
  const art = page.locator(".event-poster .event-art").first();
  await expect(art).toBeVisible();
  await expect(art.locator("svg")).toHaveCount(0);
  answer();
  await expect(art.locator("svg")).toBeVisible();
});
