import { expect, openDockTab, test } from "./fixtures";

/**
 * The suite orca (docs/ORCA.md): one shared pet for Josh, Joel and Arav.
 * Chores feed it, workouts train it, and its name is shared by every profile.
 */
test.describe("Suite orca on iPhone", () => {
  test("sits above every tab and is fed when a chore is done", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const bar = page.locator(".orca-bar");
    for (const tab of ["Calendar", "Gym", "Chores", "Dining"] as const) {
      await openDockTab(page, tab);
      await expect(bar).toBeVisible();
    }
    // Profile screens (To Do, Settings, Campus hours) leave the bar out.
    await page.locator(".mobile-nav-wrap").getByRole("button", { name: /^Profile and more/ }).click();
    await page.getByRole("dialog", { name: "Profiles" }).getByRole("button", { name: /^Settings/ }).click();
    await expect(bar).toBeHidden();

    await openDockTab(page, "Chores");
    await page.getByRole("button", { name: /^Complete / }).first().click();
    await expect(page.locator(".lifeos-toast").filter({ hasText: /You fed / })).toBeVisible();
    await expect(page.locator(".orca-scene[data-act=\"fish\"]")).toBeVisible();
  });

  test("a new name reaches another profile", async ({ browser, page }) => {
    const name = `Orca ${Date.now().toString(36).slice(-4)}`;
    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator(".orca-bar_open").click();
    const sheet = page.getByRole("dialog", { name: /the suite orca$/ });
    await sheet.getByRole("button", { name: /^Rename / }).click();
    await sheet.getByLabel("Orca name").fill(name);
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(sheet.getByRole("heading", { name })).toBeVisible();

    const other = await browser.newPage();
    await other.addInitScript(() => localStorage.setItem("lifeos.personal-profile.v1", "arav"));
    await other.goto(page.url());
    await expect(other.locator(".orca-bar")).toHaveAttribute("aria-label", `${name}, the suite orca`);
    await other.close();

    // Put the shared default back so later runs start from the same name.
    await sheet.getByRole("button", { name: /^Rename / }).click();
    await sheet.getByLabel("Orca name").fill("Tide");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(sheet.getByRole("heading", { name: "Tide" })).toBeVisible();
  });
});
