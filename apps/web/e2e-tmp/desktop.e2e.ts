import { expect, hold, savePreferences, test } from "./fixtures";

/** The computer layout: a sidebar, a mouse and a keyboard. */
test.describe("LifeOS on a computer", () => {
  test.use({ viewport: { width: 1280, height: 560 }, isMobile: false, hasTouch: false });

  test("every screen scrolls with the mouse wheel while the sidebar stays put", async ({ page }) => {
    await savePreferences(page, { gymLayout: "detailed", choresLayout: "detailed" });
    for (const view of ["roommates", "utd#gym", "settings"]) {
      await page.goto(`/?view=${view}`, { waitUntil: "load" }); await page.waitForTimeout(1500);
      await page.mouse.move(800, 400);
      // Opening a section puts its saved scroll back once, so keep turning the wheel as a person would.
      await expect.poll(async () => {
        await page.mouse.wheel(0, 200);
        return page.evaluate(() => Math.max(
          ...[...document.querySelectorAll(".workspace, .utd-hub_content")].map((element) => element.scrollTop)));
      }, { message: view }).toBeGreaterThan(0);
      await expect(page.locator(".brand-lockup")).toBeInViewport();
    }
  });

  test("Settings links jump to their section and mark it, without moving the app", async ({ page }) => {
    await page.goto("/?view=settings", { waitUntil: "load" }); await page.waitForTimeout(1500);
    const sections = page.getByRole("navigation", { name: "Settings sections" });
    await sections.getByRole("link", { name: "Tide" }).click();
    await expect(page.getByRole("heading", { name: "Tide", exact: true })).toBeInViewport();
    await expect(sections.getByRole("link", { name: "Tide" })).toHaveAttribute("aria-current", "location");
    expect(await page.locator(".app-shell").evaluate((element) => element.scrollTop)).toBe(0);
  });

  test("right-click opens the same menu as a hold", async ({ page }) => {
    await page.goto("/?view=roommates", { waitUntil: "load" }); await page.waitForTimeout(1500);
    const row = page.getByRole("region", { name: "Your chores" }).locator(".simple-row").first();
    const title = await row.locator("strong").innerText();
    const menu = page.getByRole("dialog", { name: title });
    await row.locator(".simple-check").click({ button: "right" });
    await expect(menu.getByRole("button", { name: "Give to Joel" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await hold(page, row.locator(".simple-check"));
    await expect(menu).toBeVisible();
    await menu.getByRole("button", { name: "Cancel" }).click();
    // Nothing above checked the chore.
    await expect(row.locator(".simple-check")).toHaveAttribute("aria-pressed", "false");

    await page.locator(".sidebar").getByRole("button", { name: "Dining", exact: true }).click({ button: "right" });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("region", { name: "Edit tabs" })).toHaveCount(0);
  });
});
