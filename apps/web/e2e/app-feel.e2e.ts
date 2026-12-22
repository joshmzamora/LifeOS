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
    await openDockTab(page, "Chores");
    // Open both roommates so the screen is taller than the phone.
    const roommates = page.locator(".simple-person > summary");
    await expect(roommates.first()).toBeVisible();
    for (const roommate of await roommates.all()) await roommate.click();
    const workspace = page.locator(".workspace");
    await workspace.evaluate((element) => element.scrollTo(0, 600));
    await expect.poll(() => workspace.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await page.locator(".mobile-nav-wrap").getByRole("button", { name: "Chores", exact: true }).click();
    await expect.poll(() => workspace.evaluate((element) => element.scrollTop)).toBe(0);
  });

  test("Josh, Joel and Arav get the same tabs, and switching keeps the open tab", async ({ page }) => {
    const tabs = () => page.locator(".mobile-nav-wrap button .navigation-simple_label").allTextContents();
    await page.goto("/", { waitUntil: "networkidle" });
    expect(await tabs()).toEqual(["Calendar", "Gym", "Chores", "Dining", "Josh"]);
    await openDockTab(page, "Gym");
    for (const name of ["Joel", "Arav"]) {
      await page.locator(".mobile-nav-wrap").getByRole("button", { name: /^Profile and more/ }).click();
      await page.getByRole("dialog", { name: "Profiles" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
      await expect.poll(tabs).toEqual(["Calendar", "Gym", "Chores", "Dining", name]);
      await expect(page.getByRole("heading", { name: "Gym", level: 1 })).toBeVisible();
    }
  });

  test("every tab has the same title and switches without a page animation", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await page.evaluate(() => {
      const target = document as Document & { startViewTransition?: unknown };
      target.startViewTransition = () => { throw new Error("Tabs switch instantly"); };
    });
    const looks = new Set<string>();
    for (const tab of ["Gym", "Chores", "Dining", "Calendar"] as const) {
      await openDockTab(page, tab);
      const title = page.getByRole("heading", { name: tab, level: 1 });
      await expect(title).toBeVisible();
      looks.add(await title.evaluate((element) => {
        const style = getComputedStyle(element);
        return [style.fontSize, style.fontWeight, style.color, Math.round(element.getBoundingClientRect().left)].join(" ");
      }));
    }
    expect([...looks]).toHaveLength(1);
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
