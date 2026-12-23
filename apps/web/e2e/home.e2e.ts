import { expect, expectTodoSaved, openTaskLists, savePreferences, test, uniqueTitle } from "./fixtures";

/** Home and the keyboard: what a computer gets that a phone doesn't. */
test.describe("Home on a computer", () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

  test("a fresh launch opens Home, and its cards act on the real lists", async ({ page }) => {
    const title = uniqueTitle("Print lab report");
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /^Good .*, Josh$/ })).toBeVisible();
    const todo = page.getByRole("region", { name: "To Do", exact: true });
    await todo.getByLabel("Add a task").fill(title);
    await todo.getByLabel("Add a task").press("Enter");
    await expect(todo.getByRole("button", { name: `Complete ${title}` })).toBeVisible();

    await page.locator(".sidebar").getByRole("button", { name: "To Do", exact: true }).click();
    await openTaskLists(page);
    await expect(page.locator('[data-lifeos-task-row="true"]', { hasText: title })).toBeVisible();
    await expectTodoSaved(page);
    await page.locator(".sidebar").getByRole("button", { name: "Home", exact: true }).click();
    await todo.getByRole("button", { name: `Complete ${title}` }).click();
    await expect(todo.getByRole("button", { name: `Complete ${title}` })).toHaveCount(0);

    await page.getByRole("region", { name: "Next workout" }).getByRole("button", { name: /^Start / }).click();
    await expect(page.getByRole("region", { name: "Active workout" })).toBeVisible();
  });

  test("cards can be dragged, widened, removed and added, and stay that way", async ({ page }) => {
    await page.goto("/?view=home", { waitUntil: "networkidle" });
    const order = () => page.locator(".home-card").evaluateAll((cards) => cards.map((card) => (card as HTMLElement).dataset.card));
    expect(await order()).toEqual(["todo", "chores", "gym", "calendar", "dining", "tide"]);
    await page.getByRole("button", { name: "Customize" }).click();
    await page.locator('[data-card="gym"]').dragTo(page.locator('[data-card="todo"]'));
    await expect.poll(order).toEqual(["gym", "todo", "chores", "calendar", "dining", "tide"]);

    await page.getByRole("button", { name: "More for Tide" }).click();
    await page.getByRole("button", { name: "Remove from Home" }).click();
    await page.getByRole("button", { name: "More for To Do" }).click();
    await page.getByRole("button", { name: "Make wide" }).click();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.reload({ waitUntil: "networkidle" });
    await expect.poll(order).toEqual(["gym", "todo", "chores", "calendar", "dining"]);
    await expect(page.locator('[data-card="todo"]')).toHaveAttribute("data-wide", "true");
    await page.getByRole("button", { name: "Customize" }).click();
    await page.getByRole("button", { name: "Add Tide" }).click();
    await expect.poll(order).toContain("tide");
  });

  test("number keys and Ctrl+K go places and add tasks, but never while typing", async ({ page }) => {
    const title = uniqueTitle("3 email professor");
    await page.goto("/?view=home", { waitUntil: "networkidle" });
    await page.keyboard.press("4");
    await expect(page.getByRole("heading", { name: "Chores", level: 1 })).toBeVisible();
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: "Go to or add" });
    await palette.getByRole("combobox").fill("din");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Dining", level: 1 })).toBeVisible();
    await page.keyboard.press("1");
    const todo = page.getByRole("region", { name: "To Do", exact: true });
    // The 3 in the title must not switch to Gym.
    await page.keyboard.press("Control+k");
    await page.keyboard.type(title);
    await page.keyboard.press("Enter");
    await expect(palette).toHaveCount(0);
    await expect(todo.getByRole("button", { name: `Complete ${title}` })).toBeVisible();
  });
});

test("Home keeps Customize on a narrow phone with larger text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await savePreferences(page, { textSize: "large" });
  await page.goto("/?view=home");
  await expect(page.getByRole("button", { name: "Customize", exact: true })).toBeInViewport({ ratio: 1 });
});
