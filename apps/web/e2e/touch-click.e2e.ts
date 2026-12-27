import type { Locator, Page } from "@playwright/test";
import { DETAILED, expect, hold, openDockTab, openMoreScreen, openSettingsGroup, openTaskLists, startInApp, test, uniqueTitle } from "./fixtures";

/**
 * iPhone's own click on finishing something (touch-click.tsx). The engine here has no switch control, so these
 * check what WebKit's source asks for: a finger's own click that lands on a switch, which was no switch while
 * the finger was down, or it would flip after every scroll and hold too.
 */
type Heard = { type: string; onSwitch: boolean; onClicker: boolean; trusted: boolean };

async function listen(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(HTMLInputElement.prototype, "switch", { configurable: true, get(this: Element) { return this.hasAttribute("switch"); } });
    const heard: Heard[] = [];
    Object.assign(window, { heard });
    for (const type of ["touchstart", "touchend", "click"]) window.addEventListener(type, (event) => {
      const target = event.target as Element;
      heard.push({ type, onSwitch: target.matches("[switch]"), onClicker: target.matches(".touch-click"), trusted: event.isTrusted });
    }, { capture: true, passive: true });
  });
}
const heard = (page: Page) => page.evaluate(() => (window as unknown as { heard: Heard[] }).heard.splice(0));

/** A finger, through the engine's own touch events. */
async function tap(page: Page, button: Locator) {
  await button.scrollIntoViewIfNeeded();
  const box = (await button.boundingBox())!;
  await heard(page);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}
/** Other specs share this suite, so a chore starts however they left it. Taps it twice, back to where it was. */
async function flips(page: Page, chore: Locator) {
  await expect(chore).toBeVisible();
  const [first, second] = await chore.getAttribute("aria-pressed") === "true" ? ["false", "true"] : ["true", "false"];
  for (const pressed of [first, second]) { await tap(page, chore); await expect(chore).toHaveAttribute("aria-pressed", pressed); }
}
const CLICKED = [
  { type: "touchstart", onSwitch: false, onClicker: true, trusted: true },
  { type: "touchend", onSwitch: false, onClicker: true, trusted: true },
  { type: "click", onSwitch: true, onClicker: true, trusted: true },
];

test.beforeEach(({ page }) => listen(page));

test("a chore clicks once per tap and stays one button for a hold, the keyboard and VoiceOver", async ({ page }) => {
  await page.goto("/?view=roommates", { waitUntil: "networkidle" });
  const list = page.getByRole("list", { name: "Your chores", exact: true });
  const chore = list.locator(".simple-check").first();
  await expect(chore).toBeVisible();
  const before = await chore.getAttribute("aria-pressed") === "true";
  for (const done of [!before, before, !before].map(String)) {
    await tap(page, chore);
    await expect(chore).toHaveAttribute("aria-pressed", done);
    expect(await heard(page)).toEqual(CLICKED);
  }
  await expect(page.locator("[switch]")).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.matches(".touch-click"))).toBe(false);
  await hold(page, chore);
  await expect(page.getByRole("button", { name: before ? "Mark done" : "Mark not done", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(chore).toHaveAttribute("aria-pressed", String(!before));
  await chore.press("Space");
  await expect(chore).toHaveAttribute("aria-pressed", String(before));
  // The Detailed board and the private list below it.
  await page.evaluate((detailed) => localStorage.setItem("lifeos.profile-state.josh.v1:lifeos.preferences", JSON.stringify(detailed)), DETAILED);
  await page.reload({ waitUntil: "networkidle" });
  const check = page.locator(".suite-personal .suite-instance-check").first();
  await flips(page, check);
  expect(await heard(page)).toEqual(CLICKED);
  const title = uniqueTitle("Sweep");
  await page.getByLabel("Chore name").fill(title);
  await page.locator(".chore-board_composer").getByRole("button", { name: "Add", exact: true }).click();
  const mine = page.getByRole("button", { name: `Complete ${title}` });
  await tap(page, mine);
  // Finishing it plans the next round, so the finished one is the proof.
  await expect(page.locator(`[aria-label="Restore ${title}"]`)).toHaveCount(1);
  expect(await heard(page)).toEqual(CLICKED);
});

test("a task clicks, and the Touch feedback setting is there to turn it off", async ({ page }) => {
  await page.goto("/?view=todo", { waitUntil: "networkidle" });
  await openTaskLists(page);
  const title = uniqueTitle("Click");
  const field = page.getByRole("textbox", { name: "Add task to Personal" });
  await field.fill(title);
  await field.press("Enter");
  const check = page.getByRole("button", { name: `Mark ${title} complete` });
  await tap(page, check);
  await expect(check).toHaveCount(0);
  expect(await heard(page)).toEqual(CLICKED);

  await openMoreScreen(page, "Settings");
  await openSettingsGroup(page, "Customize the look");
  const setting = page.getByRole("switch", { name: /^Touch feedback/ });
  await expect(setting).toBeChecked();
  await setting.click();
  await page.goto("/?view=roommates", { waitUntil: "networkidle" });
  const chore = page.getByRole("list", { name: "Your chores", exact: true }).locator(".simple-check").first();
  await expect(chore).toBeVisible();
  await expect(page.locator(".touch-click")).toHaveCount(0);
  await flips(page, chore);
});

test("logging a set clicks once, saves what is being typed and ignores a double tap", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await openDockTab(page, "Gym");
  await page.getByRole("button", { name: /^Start / }).click();
  await page.getByRole("button", { name: "Focus mode" }).click();
  const log = page.locator(".gym-surface_shell");
  const weight = log.getByRole("textbox", { name: / weight$/ });
  await weight.fill("95");
  // Keep actual touch events. Browser automation can spend more than the
  // double-tap window locating the same button a second time.
  const firstTap = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(firstTap);
  await tap(page, log.getByRole("button", { name: "Log set 1" }));
  await page.clock.setFixedTime(firstTap + 120);
  await tap(page, log.locator(".focus-log"));
  await expect(log.getByRole("button", { name: /^Set 1, 95 × \d+, done$/ })).toBeVisible();
  await expect(log.getByRole("button", { name: "Log set 2" })).toBeVisible();
  await page.clock.setFixedTime(firstTap + 750);
  await tap(page, log.getByRole("button", { name: "Log set 2" }));
  await expect(log.getByRole("button", { name: /^Set 2, 95 × \d+, done$/ })).toBeVisible();
  expect(await heard(page)).toEqual(CLICKED);
});

test("Home's checks click too", async ({ page }) => {
  // Joel's list is short. Other specs leave tasks in Josh's, and Home shows only the first eight.
  await page.addInitScript(() => localStorage.setItem("lifeos.personal-profile.v1", "joel"));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/?view=home", { waitUntil: "networkidle" });
  const title = uniqueTitle("Home click");
  await page.getByLabel("Add a task").fill(title);
  await page.getByLabel("Add a task").press("Enter");
  const check = page.getByRole("button", { name: `Complete ${title}` });
  await tap(page, check);
  await expect(check).toHaveCount(0);
  expect(await heard(page)).toEqual(CLICKED);
  const chore = page.locator(".home-chores .simple-check").first();
  await flips(page, chore);
  expect(await heard(page)).toEqual(CLICKED);
});

test("without iPhone's switches nothing is added", async ({ browser, page }) => {
  const other = await browser.newPage();
  await startInApp(other);
  await other.goto(new URL("/?view=roommates", page.url() === "about:blank" ? `http://127.0.0.1:${process.env.E2E_PORT ?? 8788}` : page.url()).href);
  await expect(other.locator(".simple-check").first()).toBeVisible();
  await expect(other.locator(".touch-click")).toHaveCount(0);
  await other.close();
});
