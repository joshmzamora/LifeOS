import type { Locator, Page } from "@playwright/test";
import { expect, openMoreScreen, openSettingsGroup, test } from "./fixtures";

/** Drags one finger down from the top of the sheet, a frame at a time. */
async function pull(page: Page, sheet: Locator, distance: number, { release = true } = {}) {
  const box = (await sheet.boundingBox())!;
  await page.evaluate(async ({ x, y, distance, release }) => {
    const target = document.elementFromPoint(x, y)!;
    const send = (type: string, clientY: number) => target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, pointerType: "touch", clientX: x, clientY,
    }));
    const frame = () => new Promise(requestAnimationFrame);
    send("pointerdown", y);
    for (let step = 1; step <= 10; step += 1) { send("pointermove", y + distance * step / 10); await frame(); }
    // A finger that rests before lifting adds no flick.
    await new Promise((resolve) => setTimeout(resolve, 120));
    if (release) send("pointerup", y + distance);
  }, { x: box.x + box.width / 2, y: box.y + 24, distance, release });
}
/** How many different places the sheet is painted at while `close` takes effect. */
async function framesWhileClosing(page: Page, name: string, close: () => Promise<unknown>) {
  const places = page.evaluate((text) => new Promise<number>((resolve) => {
    const seen = new Set<number>();
    const until = performance.now() + 900;
    const look = () => {
      const heading = [...document.querySelectorAll("h2")].find((item) => item.textContent === text);
      if (heading?.getClientRects().length) seen.add(Math.round(heading.getBoundingClientRect().top));
      if (performance.now() < until) requestAnimationFrame(look); else resolve(seen.size);
    };
    look();
  }), name);
  await close();
  return places;
}
const openProfiles = (page: Page) => page.locator(".profile-corner").getByRole("button").click();

test("a sheet slides away when it closes, and the page behind works at once", async ({ page }) => {
  await page.goto("/");
  await openProfiles(page);
  const sheet = page.getByRole("dialog", { name: "Profiles" });
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(900);
  expect(await framesWhileClosing(page, "Josh", () => sheet.getByRole("button", { name: "Close profiles" }).click())).toBeGreaterThan(5);
  await expect(page.locator(".sheet-exit")).toHaveCount(0);

  await openProfiles(page);
  await page.keyboard.press("Escape");
  await page.locator(".mobile-nav-wrap").getByRole("button", { name: "Gym", exact: true }).click({ timeout: 1_000 });
  await expect(page.getByRole("heading", { name: "Gym", level: 1 })).toBeVisible();
});

test("a sheet follows the finger, springs back from a short pull and closes from a long one", async ({ page }) => {
  await page.goto("/");
  await openProfiles(page);
  const sheet = page.getByRole("dialog", { name: "Profiles" });
  await page.waitForTimeout(900);
  const rest = (await sheet.boundingBox())!.y;
  await pull(page, sheet, 80, { release: false });
  expect((await sheet.boundingBox())!.y).toBeGreaterThan(rest + 60);
  await page.evaluate(() => document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, pointerType: "touch" })));
  await expect.poll(async () => (await sheet.boundingBox())!.y).toBe(rest);
  await pull(page, sheet, 260);
  await expect(sheet).toHaveCount(0);
});

test("a form with typed text resists the pull, so nothing typed is lost", async ({ page }) => {
  await page.goto("/");
  await openMoreScreen(page, "Settings");
  await openSettingsGroup(page, "Advanced");
  await page.getByRole("button", { name: "Add routine" }).first().click();
  const title = page.getByPlaceholder("Upper body workout");
  await title.fill("Stretch");
  await page.waitForTimeout(900);
  const sheet = page.getByRole("dialog").filter({ has: title });
  await pull(page, sheet, 300);
  await page.waitForTimeout(900);
  await expect(title).toHaveValue("Stretch");
  expect(await sheet.evaluate((element) => element.style.transform)).toBe("");
});

test("the review step keeps what was typed before it", async ({ page }) => {
  await page.goto("/");
  await openMoreScreen(page, "Settings");
  await openSettingsGroup(page, "Advanced");
  await page.getByRole("button", { name: "Add routine" }).first().click();
  const title = page.getByPlaceholder("Upper body workout");
  await title.fill("Stretch");
  await page.getByRole("dialog").filter({ has: title }).getByRole("button", { name: "Add routine" }).click();
  const edit = page.getByRole("button", { name: "Edit details" });
  await expect(edit).toBeVisible();
  await pull(page, page.getByRole("dialog").filter({ has: edit }), 300);
  await page.waitForTimeout(900);
  await edit.click();
  await expect(title).toHaveValue("Stretch");
});

test("a double tap opens a sheet and leaves it open", async ({ page }) => {
  await page.goto("/?view=roommates", { waitUntil: "networkidle" });
  const box = (await page.getByRole("button", { name: "Add a chore" }).boundingBox())!;
  const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.touchscreen.tap(...at);
  await page.waitForTimeout(80);
  await page.touchscreen.tap(...at);
  await page.waitForTimeout(700);
  const sheet = page.locator("dialog.lifeos-modal-sheet[open]");
  await expect(sheet).toBeVisible();
  await page.touchscreen.tap(200, 12);
  await expect(sheet).toHaveCount(0);
});
