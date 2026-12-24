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
  // Two phones follow the same path by the server's clock.
  const ocean = page.locator("#t-ocean");
  await ocean.getByRole("button", { name: "I’m on the left" }).click();
  await expect(page.locator("#ocean")).toBeVisible();
  await expect(ocean.locator("output")).toHaveText(/Clocks agree to about \d+ thousandths/);
  await page.locator("#ocean").getByRole("button", { name: "Stop" }).click();
  const [model, hello] = await Promise.all([page.request.get("/lab/tide.usdz"), page.request.get("/lab/hello")]);
  expect(model.headers()["content-type"]).toContain("model/vnd.usdz+zip");
  const { message, now } = await hello.json();
  expect(message).toBe("Pod heard you");
  expect(Math.abs(now - Date.now())).toBeLessThan(5_000);
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
});
