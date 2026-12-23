import { DETAILED, expect, openDockTab, savePreferences, test } from "./fixtures";

/**
 * The suite orca (docs/ORCA.md): one shared pet for Josh, Joel and Arav.
 * Chores feed it, workouts train it, and its name is shared by every profile.
 */
test.describe("Suite orca on iPhone", () => {
  test.beforeEach(({ page }) => savePreferences(page, DETAILED));

  test("sits above every tab and is fed when a chore is done", async ({ page }) => {
    await page.goto("/", { waitUntil: "load" }); await page.waitForTimeout(1500);
    const bar = page.locator(".orca-bar");
    for (const tab of ["Events", "Gym", "Chores", "Dining"] as const) {
      await openDockTab(page, tab);
      await expect(bar).toBeVisible();
    }
    // Profile screens leave the bar out.
    await page.locator(".mobile-nav-wrap").getByRole("button", { name: /^Profile and more/ }).click();
    await page.getByRole("dialog", { name: "Profiles" }).getByRole("button", { name: /^Settings/ }).click();
    await expect(bar).toBeHidden();

    await openDockTab(page, "Chores");
    const weekly = page.locator(".suite-week .suite-instance");
    await expect(weekly).toHaveCount(6);
    expect(new Set(await weekly.locator("strong").allTextContents()).size).toBe(6);
    await page.getByRole("button", { name: "Just mine" }).click();
    await expect(weekly).toHaveCount(2);
    await page.getByRole("button", { name: "Whole suite", exact: true }).click();
    await expect(weekly).toHaveCount(6);
    await page.getByRole("button", { name: /^Complete / }).first().click();
    await expect(page.locator(".suite-personal .suite-count")).toHaveText("1/2 done");
    await expect(page.locator(".lifeos-toast").filter({ hasText: /You fed / })).toBeVisible();
    await expect(page.locator(".orca-scene[data-act=\"fish\"]")).toBeVisible();
  });

  test("claims a weekly reward once and replays a learned trick without earning XP", async ({ page }) => {
    await page.goto("/", { waitUntil: "load" }); await page.waitForTimeout(1500);
    await openDockTab(page, "Chores");
    const mine = page.getByRole("region", { name: "Yours this week" });
    await expect(mine.locator(".suite-instance").first()).toBeVisible();
    const remaining = mine.getByRole("button", { name: /^Complete / });
    for (const button of (await remaining.all()).reverse()) await button.click();
    const bar = page.locator(".orca-bar_open");
    await expect(bar).toContainText(/Claim \d+ XP/);
    await bar.click();
    const sheet = page.getByRole("dialog", { name: /the suite orca$/ });
    await sheet.getByRole("button", { name: "Claim +30 XP", exact: true }).click();
    await expect(sheet.getByText("Claimed", { exact: true })).toBeVisible();
    const growth = await sheet.locator(".orca-sheet_hero p").innerText();
    const scene = sheet.locator(".tide-lagoon");
    await scene.click();
    await expect(scene.locator(".tide-love")).toBeVisible();
    const box = (await scene.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * .2, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(scene.locator(".orca-scene")).toHaveAttribute("data-act", "swim");
    await expect(scene).toHaveCSS("--tide-face", "-1");
    await sheet.getByRole("button", { name: "Toss ball" }).click();
    await expect(scene.locator(".tide-ball")).toBeVisible();
    await sheet.getByRole("button", { name: "Trick", exact: true }).click();
    await expect(scene.locator(".orca-scene")).toHaveAttribute("data-act", "hoop");
    await sheet.getByRole("button", { name: "Rewards", exact: true }).click();
    await sheet.getByRole("button", { name: "Play Hoop jump" }).click();
    await expect(sheet.locator('.orca-scene[data-act="hoop"]')).toBeVisible();
    await expect(sheet.getByRole("button", { name: /Spin unlocks/ })).toBeDisabled();
    await expect(sheet.locator(".orca-sheet_hero p")).toHaveText(growth);
    await sheet.getByRole("button", { name: "Crew", exact: true }).click();
    await expect(sheet.getByText("You claimed a reward")).toBeVisible();
    await page.reload({ waitUntil: "load" }); await page.waitForTimeout(1500);
    await bar.click();
    await expect(sheet.getByText("Claimed", { exact: true })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Claim +30 XP" })).toHaveCount(0);
  });

  test("ocean motion is a device preference that keeps play available", async ({ page }) => {
    await page.goto("/?view=settings", { waitUntil: "load" }); await page.waitForTimeout(1500);
    await page.getByRole("switch", { name: "Ocean motion" }).click();
    await page.goto("/?view=upcoming", { waitUntil: "load" }); await page.waitForTimeout(1500);
    await expect(page.locator(".orca-bar .orca-body")).toHaveCSS("animation-name", "none");
    await expect(page.locator(".orca-bar animate")).toHaveCount(0);
    await page.locator(".orca-bar_open").click();
    await page.getByRole("button", { name: "Pet", exact: true }).click();
    await expect(page.locator(".tide-love")).toBeVisible();
  });

  test("the swimming stroke respects live changes to Reduce Motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/", { waitUntil: "load" }); await page.waitForTimeout(1500);
    const bar = page.locator(".orca-bar");
    await expect(bar.locator('animate[attributeName="d"]')).toHaveCount(1);
    await bar.getByRole("button").click();
    const lagoon = page.locator(".tide-lagoon");
    await expect(lagoon.locator('animate[attributeName="d"]')).toHaveCount(1);
    if (await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"))) {
      await expect(lagoon.locator("canvas[data-ready]")).toBeVisible();
      await expect(bar.locator("canvas[data-ready]")).toHaveCount(1);
      await expect(lagoon.locator(".orca-swim")).toBeHidden();
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(bar.locator("animate")).toHaveCount(0);
    await expect(lagoon.locator("animate")).toHaveCount(0);
    await expect(lagoon.locator(".orca-body")).toHaveCSS("animation-name", "none");
  });

  test("keeps the illustrated orca when the model is offline", async ({ page }) => {
    await page.route("**/tide-v1.glb", route => route.abort());
    await page.goto("/", { waitUntil: "load" }); await page.waitForTimeout(1500);
    await expect(page.locator(".orca-bar .orca-swim")).toBeVisible();
    await expect(page.locator(".orca-bar canvas")).toBeHidden();
  });

  test("a new name reaches another profile", async ({ browser, page }) => {
    const name = `Orca ${Date.now().toString(36).slice(-4)}`;
    await page.goto("/", { waitUntil: "load" }); await page.waitForTimeout(1500);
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
