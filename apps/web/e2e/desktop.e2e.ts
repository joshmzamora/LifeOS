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
  test("the workout and its finish screen keep their places, so a click on reps never logs a set", async ({ page }) => {
    await page.goto("/?view=home", { waitUntil: "networkidle" });
    await page.getByRole("region", { name: "Next workout" }).getByRole("button", { name: /^Start / }).click();
    const log = page.getByRole("region", { name: "Active workout" });
    /** What a click in the middle of each control lands on. */
    const covered = (controls: string) => page.evaluate((selector) => [...document.querySelectorAll<HTMLElement>(selector)].filter((control) => {
      const box = control.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return !hit || !control.contains(hit);
    }).map((control) => control.getAttribute("aria-label") ?? control.textContent), controls);
    for (const [width, height] of [[1280, 560], [768, 1024], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      await expect(log.getByRole("button", { name: /More reps$/ })).toBeVisible();
      await expect.poll(() => covered(".gym-focus :is(.focus-dial > *, .focus-sets > button:first-child, .focus-log)"), { message: `workout at ${width}` }).toEqual([]);
    }
    const weight = log.locator(".focus-dial input").first();
    await weight.fill("100");
    await weight.press("Tab");
    await log.getByRole("button", { name: /More reps$/ }).click();
    await expect(log.getByRole("progressbar", { name: "Workout progress" })).toHaveAttribute("aria-valuenow", "0");
    await log.getByRole("button", { name: "Log set 1" }).click();
    await log.getByRole("button", { name: "Finish early" }).click();
    await page.getByRole("alertdialog", { name: "Finish workout?" }).getByRole("button", { name: "Finish workout" }).click();
    const recap = page.locator(".gym-recap");
    await expect(recap.getByRole("button", { name: "Done" })).toBeVisible();
    for (const [width, height] of [[1280, 560], [768, 1024], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      const overlaps = await recap.evaluate((screen) => {
        const parts = [...screen.children].filter((part) => getComputedStyle(part).position !== "absolute").map((part) => ({ name: part.className || part.tagName, box: part.getBoundingClientRect() })).filter(({ box }) => box.height > 0);
        return parts.flatMap((part, index) => parts.slice(index + 1).filter(({ box }) => box.top < part.box.bottom - 1 && part.box.top < box.bottom - 1).map(({ name }) => `${part.name} / ${name}`));
      });
      expect(overlaps, `finish screen at ${width}`).toEqual([]);
    }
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
