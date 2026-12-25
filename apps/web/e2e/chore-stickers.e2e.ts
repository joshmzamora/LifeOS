import type { Page } from "@playwright/test";
import { expect, hold, openDockTab, test } from "./fixtures";

const CHORE = "Trash & recycling run";

/** Opens the chore's sticker from its hold menu and returns the address that goes on the sticker. */
async function makeSticker(page: Page): Promise<string> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { (window as unknown as { copied: string }).copied = text; } } });
  });
  await page.goto("/?view=roommates");
  const row = page.locator(".simple-check", { hasText: CHORE });
  await expect(row).toHaveCount(1);
  // On weeks it is a roommate's it is folded under their name.
  await row.evaluate((element) => { const folded = element.closest("details"); if (folded) folded.open = true; });
  await hold(page, row);
  await page.getByRole("button", { name: "Make a sticker" }).click();
  const sheet = page.getByRole("dialog", { name: "Chore stickers" });
  await expect(sheet.getByRole("img", { name: `Code for ${CHORE}` })).toBeVisible();
  await sheet.getByRole("button", { name: "Copy link" }).click();
  await expect(sheet.getByText("Copied")).toBeVisible();
  return page.evaluate(() => (window as unknown as { copied: string }).copied);
}

test("a scan finishes the chore for everyone, once, and can be undone", async ({ page, browser }) => {
  const link = await makeSticker(page);
  expect(link).toMatch(/\/t\/[\w-]{16}$/);
  await page.keyboard.press("Escape");
  const done = page.locator(".simple-check[aria-pressed=true]", { hasText: CHORE });

  // Another phone's Safari, which has never opened Pod.
  const safari = await browser.newContext({ viewport: { width: 402, height: 700 }, timezoneId: "America/Chicago" });
  const phone = await safari.newPage();
  const requests: string[] = [];
  phone.on("request", (request) => { if (!request.url().startsWith("data:")) requests.push(`${request.method()} ${new URL(request.url()).pathname}`); });
  await phone.goto(link);
  await expect(phone.getByRole("heading", { name: "Who are you?" })).toBeVisible();
  await phone.waitForTimeout(500);
  expect(requests).toEqual([`GET ${new URL(link).pathname}`]);
  await expect(done).toHaveCount(0);

  // The tap arrives but its answer is lost, then there is no connection at all.
  let sent = 0;
  await phone.route("**/t/*", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    sent += 1;
    if (sent === 1) await route.fetch();
    return sent < 3 ? route.abort() : route.continue();
  });
  await phone.getByRole("button", { name: "Joel" }).click();
  await expect(phone.getByRole("alert")).toContainText("Not saved yet");
  await phone.getByRole("button", { name: "Try again" }).click();
  await expect(phone.getByRole("button", { name: "Try again" })).toBeEnabled();
  await phone.getByRole("button", { name: "Try again" }).click();
  await expect(phone.getByRole("heading", { name: "Done", exact: true })).toBeVisible();
  await expect(phone.getByText(/got a fish/)).toBeVisible();
  // Pod, open on the first phone, shows it without a reload.
  await expect(done).toHaveCount(1);

  await phone.getByRole("button", { name: "Undo" }).click();
  await expect(phone.getByText(/^Undone\./)).toBeVisible();
  await expect(done).toHaveCount(0);

  // It still knows who this is.
  await phone.goto(link);
  await expect(phone.getByRole("button", { name: "Mark done" })).toBeVisible();
  await expect(phone.getByRole("heading", { name: "Who are you?" })).toHaveCount(0);
  await phone.getByText("Not Joel?").click();
  await phone.getByRole("button", { name: "Arav" }).click();
  await expect(phone.getByText(`${CHORE}, by Arav.`)).toBeVisible();
  await phone.getByRole("button", { name: "Undo" }).click();
  await expect(phone.getByText(/^Undone\./)).toBeVisible();
  await safari.close();
});

test("the list prints several stickers and turns one off", async ({ page }) => {
  await page.addInitScript(() => { window.print = () => { document.body.dataset.printed = String(Number(document.body.dataset.printed ?? 0) + 1); }; });
  const link = await makeSticker(page);
  const sheet = page.getByRole("dialog", { name: "Chore stickers" });
  await sheet.getByRole("button", { name: "Stickers" }).click();
  await sheet.getByRole("region", { name: "Make a sticker for" }).getByRole("button", { name: "Mop hard floors" }).click();
  await expect(sheet.getByRole("img", { name: "Code for Mop hard floors" })).toBeVisible();
  await sheet.getByRole("button", { name: "Stickers" }).click();
  await sheet.getByRole("button", { name: "Print" }).click();
  await expect(sheet.getByRole("button", { name: CHORE, pressed: true })).toBeVisible();
  await expect(sheet.getByRole("img", { name: "Page 1 of 1" })).toBeVisible();
  await sheet.getByRole("button", { name: "Print" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-printed", "1");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".sticker-paper > img")).toBeVisible();
  await expect(sheet).toBeHidden();
  await page.emulateMedia({ media: "screen" });

  await sheet.getByRole("button", { name: "Stickers" }).click();
  await sheet.getByRole("navigation", { name: "Your stickers" }).getByRole("button", { name: CHORE }).click();
  await sheet.getByRole("button", { name: "Turn off" }).click();
  await sheet.getByRole("button", { name: "Turn off" }).click();
  await expect(sheet.getByRole("region", { name: "Make a sticker for" }).getByRole("button", { name: CHORE })).toBeVisible();
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "This sticker is off" })).toBeVisible();
});

test("without a connection the sheet says so and tries again", async ({ page }) => {
  await page.goto("/?view=roommates");
  await page.route("**/api/chore-stickers", (route) => route.abort());
  await openDockTab(page, "Chores");
  await page.getByRole("navigation", { name: "Stickers" }).getByRole("button").click();
  const sheet = page.getByRole("dialog", { name: "Chore stickers" });
  await expect(sheet.getByRole("alert")).toContainText("need a connection");
  await page.unroute("**/api/chore-stickers");
  await sheet.getByRole("button", { name: "Try again" }).click();
  await expect(sheet.getByRole("region", { name: "Make a sticker for" })).toBeVisible();
});
