import { expect, openSettingsGroup, test } from "./fixtures";

test("iPhone checks open from Settings, stand alone and remember their answers", async ({ page }) => {
  const errors: string[] = [], calls: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => { if (new URL(request.url()).pathname.startsWith("/api/")) calls.push(request.url()); });
  await page.goto("/?view=settings");
  await openSettingsGroup(page, "Advanced");
  await page.getByRole("link", { name: "iPhone checks" }).click();
  await expect(page).toHaveURL(/\/lab\/$/);
  calls.length = 0;
  const tests = page.locator("#tests > section");
  await expect(tests).toHaveCount(10);
  await expect(page.getByRole("heading", { name: "Open this from Pod’s icon" })).toBeVisible();
  await tests.first().getByRole("button", { name: "Tap", exact: true }).click();
  await expect(tests.first().locator("output")).toHaveText("Taps counted: 0 · 0 · 1");
  await tests.first().getByRole("button", { name: "Felt 1 and 2" }).click();
  await page.reload();
  await expect(tests.first().getByRole("button", { name: "Felt 1 and 2" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#count")).toHaveText("1 of 10 checked");
  expect([errors, calls]).toEqual([[], []]);
  const [model, ping] = await Promise.all([page.request.get("/lab/tide.usdz"), page.request.get("/lab/ping.json")]);
  expect(model.headers()["content-type"]).toContain("model/vnd.usdz+zip");
  expect(await ping.json()).toEqual({ message: "Pod heard you" });
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
});
