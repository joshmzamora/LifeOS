import { expect, hold, openSettingsGroup, savePreferences, test } from "./fixtures";

/** The computer layout: a sidebar, a mouse and a keyboard. */
test.describe("LifeOS on a computer", () => {
  test.use({ viewport: { width: 1280, height: 560 }, isMobile: false, hasTouch: false });

  test("every screen scrolls with the mouse wheel while the sidebar stays put", async ({ page }) => {
    await savePreferences(page, { gymLayout: "detailed", choresLayout: "detailed" });
    for (const view of ["roommates", "utd#gym", "settings"]) {
      await page.goto(`/?view=${view}`, { waitUntil: "networkidle" });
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

  test("Settings opens one row at a time", async ({ page }) => {
    await page.goto("/?view=settings", { waitUntil: "networkidle" });
    await openSettingsGroup(page, "Tabs");
    await expect(page.getByLabel("Pod opens on")).toBeVisible();
    await openSettingsGroup(page, "Advanced");
    await expect(page.getByRole("button", { name: "Add routine" })).toBeVisible();
    await expect(page.getByLabel("Pod opens on")).toBeHidden();
  });

  test("right-click opens the same menu as a hold", async ({ page }) => {
    await page.goto("/?view=roommates", { waitUntil: "networkidle" });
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
  test("Comet links keep each word on one line at every text size", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const link = page.locator(".sidebar .comet-links").getByRole("link", { name: "CourseBook" });
    const lines = await link.evaluate((element) => ["small", "default", "large"].map((size) => {
      document.documentElement.dataset.lifeosText = size;
      const words = document.createRange();
      words.selectNodeContents(element.lastChild!);
      return words.getClientRects().length;
    }));
    expect(lines).toEqual([1, 1, 1]);
  });

  test("Comet links work from the sidebar and keyboard search", async ({ page }) => {
    await page.goto("/");
    const links = page.locator(".sidebar").getByRole("navigation", { name: "Comet links" });
    await expect(links.getByRole("link", { name: "Canvas" })).toHaveAttribute("href", "https://elearning.utdallas.edu/");
    await expect(links.locator('a[target="_blank"][rel~="noopener"]')).toHaveCount(6);
    await page.locator(".sidebar-search").click();
    const input = page.getByRole("combobox", { name: "Go to or add" });
    await input.fill("Orion");
    await expect(page.getByRole("option", { name: /Galaxy/ })).toBeVisible();
    await input.fill("eLearning");
    await expect(page.getByRole("option", { name: /Canvas/ })).toBeVisible();
  });
});
