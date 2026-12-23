import { expect, openMoreScreen, openSettingsGroup, test, uniqueTitle } from "./fixtures";

test("finished tasks leave one after another, and the rest close the gap", async ({ page }) => {
  await page.goto("/");
  await openMoreScreen(page, "To Do");
  const field = page.getByRole("textbox", { name: "Add task to Personal" });
  const titles = ["Moment one", "Moment two", "Moment three"].map((title) => uniqueTitle(title));
  for (const title of titles) { await field.fill(title); await field.press("Enter"); await expect(page.getByRole("button", { name: `Edit ${title}` })).toBeVisible(); }

  // Two in quick succession: the second starts while the first is still leaving.
  for (const title of titles.slice(0, 2)) await page.getByRole("button", { name: `Mark ${title} complete` }).click();
  for (const title of titles.slice(0, 2)) await expect(page.getByRole("button", { name: `Edit ${title}` })).toHaveCount(0);
  await expect(page.getByRole("button", { name: `Edit ${titles[2]}` })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === "running").length)).toBe(0);
  // Settled rows sit exactly one after another inside their card. The list measures them a frame later.
  const gaps = () => page.locator(".simple-todo-view_list").first().evaluate((list) => {
    const rows = [...list.children].map((row) => row.getBoundingClientRect()).sort((left, right) => left.top - right.top);
    return [rows[0].top - list.getBoundingClientRect().top - list.clientTop, ...rows.slice(1).map((row, index) => row.top - rows[index].bottom)]
      .filter((gap) => Math.abs(gap) >= .5);
  });
  await expect.poll(gaps).toEqual([]);
});

test("the highlight of a segmented control ends on the last choice, however fast they come", async ({ page }) => {
  await page.goto("/");
  await openMoreScreen(page, "Settings");
  await openSettingsGroup(page, "Customize the look");
  const views = page.getByRole("radiogroup", { name: "Appearance" });
  for (const name of ["Light", "Dark", "Auto", "Dark"]) await views.getByRole("radio", { name, exact: true }).click();
  await expect(views.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => views.evaluate((nav) => nav.getAnimations({ subtree: true }).filter((animation) => animation.playState === "running").length)).toBe(0);
  expect(await views.evaluate((nav) => [...nav.children].map((option) => getComputedStyle(option, "::before").content !== "none"))).toEqual([false, false, false, true]);
});
