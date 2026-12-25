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
  await expect(tests).toHaveCount(9);
  await expect(page.getByRole("heading", { name: "Open this from Pod’s icon" })).toBeVisible();
  await tests.first().getByRole("button", { name: "Tap", exact: true }).click();
  await expect(tests.first().locator("output")).toHaveText("Taps counted: 0 · 0 · 1");
  await tests.first().getByRole("button", { name: "Felt 1 and 2" }).click();
  await page.reload();
  // What is done steps aside.
  await expect(tests).toHaveCount(8);
  await page.getByText("1 already done").click();
  await expect(page.locator("#t-click").getByRole("button", { name: "Felt 1 and 2" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#count")).toHaveText("1 of 9 checked");
  expect([errors, calls]).toEqual([[], []]);
  // Two phones follow the same path by the server's clock.
  const ocean = page.locator("#t-ocean");
  await ocean.getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("img", { name: "Code for the other phone" })).toBeVisible();
  await expect(ocean.locator("output")).toHaveText(/Clocks agree to about \d+ thousandths/);
  const other = await page.context().newPage();
  await other.goto("/lab/#right");
  // The dot leaves one phone where it enters the other.
  const dot = (phone: typeof page) => phone.evaluate(() => { const box = document.querySelector("#ocean > b")!.getBoundingClientRect(); return [(box.left + box.width / 2) / innerWidth, Date.now()]; });
  await expect(other.locator("#ocean")).toBeVisible();
  await expect(other.locator("#join")).toBeHidden();
  const [here, there] = await Promise.all([dot(page), dot(other)]);
  expect(Math.abs(here[0] - 1 - there[0])).toBeLessThan(.25);
  await other.close();
  await page.getByRole("button", { name: "It’s moving there too" }).click();
  await page.locator("#judge").getByRole("button", { name: "Smooth" }).click();
  await expect(page.locator("#count")).toHaveText("2 of 9 checked");
  const [model, hello] = await Promise.all([page.request.get("/tide-room-calf-v1.usdz"), page.request.get("/lab/hello")]);
  expect(model.headers()["content-type"]).toContain("model/vnd.usdz+zip");
  const { now } = await hello.json();
  expect(Math.abs(now - Date.now())).toBeLessThan(5_000);
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
});
