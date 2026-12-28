import type { Route } from "@playwright/test";
import { expect, openDockTab, test } from "./fixtures";

function menuFor(route: Route) {
  const date = new URL(route.request().url()).searchParams.get("date");
  const period = (name: string) => ({
    id: name.toLowerCase(),
    name,
    categories: [
      { id: `${name}-grill`, name: "Grill", items: [{ id: `${name}-1`, name: `E2E ${name} Dish`, calories: "450", labels: ["Vegetarian"] }] },
      { id: `${name}-condiments`, name: "Condiments", items: [{ id: `${name}-2`, name: "E2E Ketchup", labels: [] }] },
    ],
  });
  return route.fulfill({
    json: {
      periods: [period("Breakfast"), period("Lunch"), period("Dinner")],
      unavailable: false,
      date,
      fetchedAt: new Date().toISOString(),
      source: "Dine On Campus",
      sourceUrl: "https://dineoncampus.com/utdallas",
    },
  });
}

test.describe("Dining on iPhone", () => {
  test("shows today's menu even when the dining status feed is down", async ({ page }) => {
    // The fixtures already fail the status feed; only the menu answers.
    await page.route("**/api/integrations/utd/dining/menu**", menuFor);
    await page.goto("/");
    await openDockTab(page, "Dining");

    await expect(page).toHaveURL(/view=utd#dining/);
    await expect(page.getByText(/E2E (Breakfast|Lunch|Dinner) Dish/).first()).toBeVisible({ timeout: 15_000 });
  });

  test("keeps today's saved dishes on screen when a refresh fails", async ({ page }) => {
    await page.route("**/api/integrations/utd/dining/menu**", menuFor);
    await page.goto("/?view=utd#dining");
    const dish = page.getByText(/E2E (Breakfast|Lunch|Dinner) Dish/).first();
    await expect(dish).toBeVisible({ timeout: 15_000 });

    // The provider goes down. The same-day cache must still paint the menu.
    await page.unroute("**/api/integrations/utd/dining/menu**", menuFor);
    await page.route("**/api/integrations/utd/dining/menu**", (route) => route.fulfill({ status: 503, json: { error: "down" } }));
    await page.reload();
    await expect(page.getByText(/E2E (Breakfast|Lunch|Dinner) Dish/).first()).toBeVisible({ timeout: 15_000 });
  });
});

test("a favorite follows the same dish across days and meal swipes stay inside Dining", async ({ page }) => {
  await page.route("**/api/integrations/utd/dining/menu**", menuFor);
  await page.goto("/?view=utd#dining");
  await page.getByRole("button", { name: "Breakfast", exact: true }).click();
  const grill = page.getByRole("button", { name: /^Grill/ });
  await grill.click();
  await page.getByRole("button", { name: "Favorite E2E Breakfast Dish" }).click();
  await page.getByRole("button", { name: "Next day" }).click();
  await page.getByRole("button", { name: "Breakfast", exact: true }).click();
  await expect(grill).toContainText("♥ E2E Breakfast Dish");
  await page.locator(".dhw-menu-grid").evaluate(element => {
    for (const [type, clientX] of [["touchstart", 250], ["touchend", 100]] as const) {
      const points = [{ clientX, clientY: 320 }];
      element.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { touches: points, changedTouches: points }));
    }
  });
  await expect(page.getByRole("button", { name: "Lunch", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(grill).not.toContainText("♥");
  await expect(page).toHaveURL(/#dining/);
});

test("a favorite opens the right meal and station even when sides are hidden", async ({ page }) => {
  await page.route("**/api/integrations/utd/dining/menu**", menuFor);
  await page.goto("/?view=utd#dining");
  const meal = (name: string) => page.getByRole("button", { name, exact: true });
  await meal("Dinner").click();
  await page.locator(".dhw-sides").click();
  await page.getByRole("button", { name: /^Condiments/ }).click();
  const heart = meal("Favorite E2E Ketchup");
  await heart.click();
  await page.goto("/?view=home");
  await expect(page.locator('[data-card="dining"] .dhw-loved')).toHaveText("♥ E2E Ketchup");
  await page.goto("/?view=utd#dining");
  await page.reload();
  await meal("Breakfast").click();
  await expect(heart).toHaveCount(0);
  const shortcuts = page.getByRole("group", { name: "Favorites on the menu" });
  await expect(shortcuts.getByRole("button")).toHaveCount(3);
  await shortcuts.getByRole("button", { name: "Show E2E Ketchup at Condiments for Dinner" }).click();
  await expect(meal("Dinner")).toHaveAttribute("aria-pressed", "true");
  await expect(shortcuts.getByRole("button").first()).toContainText("Dinner · Condiments");
  await expect(heart).toBeFocused();
  await expect(heart).toBeInViewport();
  await heart.click();
  await expect(shortcuts).toHaveCount(0);
});
