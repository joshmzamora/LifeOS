import { expect, test as base, type Page } from "@playwright/test";

// Not the shared fixture: that one skips the website.
const test = base.extend<{ quiet: void }>({
  quiet: [async ({ page }, use) => {
    await page.route("**/api/**", (route) => route.fulfill({ status: 503, json: {} }));
    await use();
  }, { auto: true }],
});
const icon = (page: Page) => page.locator('head link[rel="apple-touch-icon"]').getAttribute("href");

test("a phone's browser opens the website, where the chosen icon is the one iPhone would add", async ({ page, request }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/get$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await icon(page)).toBe("/icons/pod-word-180.png");

  await page.getByRole("radio", { name: "Varsity" }).click();
  await page.getByRole("radio", { name: "One ring" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-corners", "sharp");
  await expect(page).toHaveURL(/\/get\/varsity-ring$/);
  await page.getByRole("button", { name: "Add to Home Screen" }).first().click();
  await expect(page.getByRole("dialog", { name: "Add to Home Screen" })).toContainText("Tap Share");
  expect(await icon(page)).toBe("/icons/varsity-ring-180.png");
  expect((await request.get("/icons/varsity-ring-180.png")).headers()["content-type"]).toBe("image/png");
  const manifest = await (await request.get(await page.locator('head link[rel="manifest"]').getAttribute("href") ?? "")).json();
  expect(manifest).toMatchObject({ name: "Pod", start_url: "/?icon=varsity-ring" });
  await expect(page.locator('head link[rel="manifest"]')).toHaveCount(1);
});

test("the demo plays: tabs, a checked chore, a started workout and Tide", async ({ page }) => {
  await page.goto("/get");
  const phone = page.getByRole("group", { name: "Demo" });
  await expect(phone.locator(".event-poster")).toBeVisible();
  await phone.getByRole("button", { name: "Chores", exact: true }).click();
  await expect(page.locator(".door-caption")).toContainText("Whose turn it is");
  const chore = phone.getByRole("button", { name: /Take out the trash/ });
  await chore.click();
  await expect(chore).toHaveAttribute("aria-pressed", "true");
  await page.locator(".door-inside").getByRole("button", { name: /^Gym/ }).click();
  await expect(phone.getByRole("button", { name: "Gym", exact: true })).toHaveAttribute("data-active", "true");
  await phone.getByRole("button", { name: "Start" }).click();
  await expect(phone.getByRole("button", { name: /Bench press/ })).toBeVisible();
  await page.locator(".door-inside").getByRole("button", { name: /^Tide/ }).click();
  await phone.getByRole("button", { name: "Backflip" }).click();
  await phone.getByRole("button", { name: "Close Tide" }).click();
  await expect(phone.getByRole("button", { name: /Bench press|Start/ })).toBeVisible();
});

test("looking around opens the app with a profile of its own, and the website stays away after that", async ({ page }) => {
  await page.goto("/get");
  await page.getByRole("link", { name: "Just look around" }).click();
  await expect(page.locator(".app-shell")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("lifeos.personal-profile.v1"))).toBe("none");
  await page.goto("/");
  await expect(page.locator(".app-shell")).toBeVisible();
  await expect(page).not.toHaveURL(/get/);
});

test("the installed app opens in its icon's colors and vibe, and asks who it is for once", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await page.goto("/?icon=arcade-rings");
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-icon", "arcade");
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-accent", "purple");
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-lettering", "typed");
  const profiles = page.getByRole("dialog", { name: /profile/i });
  await expect(profiles).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-icon", "arcade");
  await expect(page.locator(".lifeos-launch-screen")).toHaveCount(0);
  await page.waitForTimeout(2_500);
  await expect(profiles).toHaveCount(0);
});
