import type { Page } from "@playwright/test";
import { expect, openMoreScreen, openSettingsGroup, test, uniqueTitle } from "./fixtures";

/** Adds a routine, turns it off while offline, then reconnects to a server that rejects the change. */
async function rejectOfflineChange(page: Page) {
  const title = uniqueTitle("E2E routine");
  // A new device first saves its class schedule; a routine added meanwhile would need a second review.
  let lastSave = Date.now();
  page.on("response", (response) => { if (response.url().includes("/api/proposals/")) lastSave = Date.now(); });
  await page.goto("/?view=settings");
  await expect.poll(() => Date.now() - lastSave).toBeGreaterThan(1_500);
  await openSettingsGroup(page, "Advanced");
  await page.getByRole("button", { name: "Add routine" }).first().click();
  await page.getByPlaceholder("Upper body workout").fill(title);
  await page.getByRole("dialog").getByRole("button", { name: "Add routine" }).click();
  await page.getByRole("button", { name: "Apply changes" }).click();
  const routine = page.locator("li", { hasText: title });
  await expect(routine.getByRole("button", { name: "Deactivate" })).toBeVisible();

  await page.context().setOffline(true);
  await routine.getByRole("button", { name: "Deactivate" }).click();
  await expect(routine.getByRole("button", { name: "Activate", exact: true })).toBeVisible();

  await page.route("**/api/commands/proposals", (route) => route.fulfill({ status: 400, json: { code: "invalid_command", error: "rejected in e2e" } }));
  await page.context().setOffline(false);
  const bar = page.getByRole("status").filter({ hasText: "1 change didn’t save" });
  // The routine is far down Settings; the bar must be on screen without scrolling up.
  await expect(bar).toBeInViewport();
  // The rejected change is no longer shown as if it had been saved.
  await expect(routine.getByRole("button", { name: "Deactivate" })).toBeVisible();
  return { bar, routine };
}

test.describe("An offline change the server rejects", () => {
  test("stays in the bar until Retry saves it", async ({ page }) => {
    const { bar, routine } = await rejectOfflineChange(page);
    await bar.getByRole("button", { name: "Retry" }).click();
    await expect(bar.getByRole("button", { name: "Retry" })).toBeEnabled();
    await expect(bar).toBeVisible();

    await page.unroute("**/api/commands/proposals");
    await bar.getByRole("button", { name: "Retry" }).click();
    await expect(bar).toHaveCount(0);
    await expect(routine.getByRole("button", { name: "Activate", exact: true })).toBeVisible();
    await page.reload();
    await openSettingsGroup(page, "Advanced");
    await expect(routine.getByRole("button", { name: "Activate", exact: true })).toBeVisible();
    await expect(bar).toHaveCount(0);
  });

  test("is still reported on another screen after a reload, and Discard drops it", async ({ page }) => {
    const { bar, routine } = await rejectOfflineChange(page);
    // A bare "/" reopens Settings, scrolled down, where the profile button is hidden.
    await page.goto("/?view=upcoming");
    await expect(page.getByRole("heading", { name: "Events", level: 1 })).toBeVisible();
    await expect(bar).toBeVisible();
    await bar.getByRole("button", { name: "Discard" }).click();
    await expect(bar).toHaveCount(0);

    await page.unroute("**/api/commands/proposals");
    await page.reload();
    await openMoreScreen(page, "Settings");
    await openSettingsGroup(page, "Advanced");
    await expect(routine.getByRole("button", { name: "Deactivate" })).toBeVisible();
    await expect(bar).toHaveCount(0);
  });
});
