import { expect, openMoreScreen, test } from "./fixtures";

test("a screen whose file is gone offers Reload, which opens it without losing saved data", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Calendar", level: 1 })).toBeVisible();
  await page.evaluate(() => localStorage.setItem("lifeos.e2e.saved", "kept"));
  let loads = 0;
  page.on("load", () => { loads += 1; });

  // What an update does to an app left open: files it hasn't fetched yet are gone.
  await page.route("**/_next/static/**", (route) => route.fulfill({ status: 404, body: "" }));
  await openMoreScreen(page, "Settings");
  await expect(page.getByRole("heading", { name: "This screen didn’t load" })).toBeVisible();
  // It waits for a tap instead of reloading in a loop.
  await page.waitForTimeout(1_500);
  expect(loads).toBe(0);

  await page.unroute("**/_next/static/**");
  await page.getByRole("button", { name: "Reload" }).click();
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
  await expect.poll(() => loads).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem("lifeos.e2e.saved"))).toBe("kept");
});

test("Open Calendar leaves a screen that still can't load", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Calendar", level: 1 })).toBeVisible();
  await page.route("**/_next/static/**", (route) => route.fulfill({ status: 404, body: "" }));
  await openMoreScreen(page, "Settings");
  await expect(page.getByRole("heading", { name: "This screen didn’t load" })).toBeVisible();
  await page.unroute("**/_next/static/**");
  await page.getByRole("link", { name: "Open Calendar" }).click();
  await expect(page.getByRole("heading", { name: "Calendar", level: 1 })).toBeVisible();
});
