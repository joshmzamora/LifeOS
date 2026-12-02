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
    await expect(page.getByText("E2E Ketchup")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Search Dining Hall West menu" })).toBeVisible();
    const condiments = page.getByRole("button", { name: /Condiments/ });
    await expect(condiments).toHaveAttribute("aria-expanded", "true");
    await condiments.click();
    await expect(page.getByText("E2E Ketchup")).not.toBeVisible();
    await condiments.click();
    await expect(page.getByText("E2E Ketchup")).toBeVisible();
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
