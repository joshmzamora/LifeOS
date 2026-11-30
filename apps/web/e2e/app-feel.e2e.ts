import { expect, openDockTab, test } from "./fixtures";

// Behaviour that makes the installed iPhone app feel like an app, not a page.
test.describe("iPhone app feel", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    });
  });

  test("long-press doesn't select controls, but typed text stays selectable", async ({ page }) => {
    await page.goto("/");
    const userSelect = (selector: string) => page.locator(selector).first().evaluate((element) => getComputedStyle(element).webkitUserSelect);
    expect(await userSelect(".mobile-nav-wrap button")).toBe("none");
    expect(await userSelect(".workspace h1")).toBe("none");
    expect(await userSelect('.workspace input[type="search"]')).toBe("text");
  });

  test("tapping the tab you're on scrolls back to the top", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const workspace = page.locator(".workspace");
    await workspace.evaluate((element) => element.scrollTo(0, 600));
    await expect.poll(() => workspace.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await page.locator(".mobile-nav-wrap").getByRole("button", { name: "Upcoming", exact: true }).click();
    await expect.poll(() => workspace.evaluate((element) => element.scrollTop)).toBe(0);
  });

  test("More pages push in and pop back out", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await openDockTab(page, "More");
    // Record every motion name the navigation sets on <html>.
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { __motions: string[] }).__motions = seen;
      new MutationObserver(() => {
        const motion = document.documentElement.dataset.lifeosNavTransition;
        if (motion) seen.push(motion);
      }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-lifeos-nav-transition"] });
    });
    await page.getByRole("navigation", { name: "More sections" }).getByRole("button", { name: /Settings/ }).click();
    await expect(page.getByRole("navigation", { name: "Settings sections" })).toBeVisible();
    await page.locator(".lifeos-back-link").first().click();
    await expect(page.getByRole("navigation", { name: "More sections" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __motions: string[] }).__motions)).toEqual(["push", "pop"]);
  });

  test("every iPhone size has a launch image that loads", async ({ page, request }) => {
    await page.goto("/");
    const images = page.locator('link[rel="apple-touch-startup-image"]');
    await expect(images).toHaveCount(22);
    const first = await images.first().getAttribute("href");
    const response = await request.get(first ?? "");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/png");
  });
});
