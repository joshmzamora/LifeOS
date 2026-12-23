import { devices } from "@playwright/test";
import { expect, openMoreScreen, openTaskLists, expectTodoSaved, test, uniqueTitle, startInApp } from "./fixtures";

test.describe("To Do on iPhone", () => {
  test("adds a task inline, completes it, and keeps it after a reload", async ({ page }) => {
    const title = uniqueTitle("E2E groceries");
    await page.goto("/?view=todo", { waitUntil: "networkidle" });
    await openTaskLists(page);

    const entry = page.getByRole("textbox", { name: "Add task to Personal" });
    await entry.fill(title);
    await entry.press("Enter");

    const row = page.locator('[data-lifeos-task-row="true"]', { hasText: title });
    await expect(row).toBeVisible();
    await expect(entry).toHaveValue("");
    await expectTodoSaved(page);

    // Saved to the Worker, not only to this tab: a fresh load still has it.
    await page.reload();
    await openTaskLists(page);
    await expect(page.locator('[data-lifeos-task-row="true"]', { hasText: title })).toBeVisible();

    await page.getByRole("button", { name: `Mark ${title} complete` }).click();
    await expectTodoSaved(page);
    await expect(page.locator('[data-lifeos-task-row="true"][data-lifeos-task-completed="false"]', { hasText: title })).toHaveCount(0);

    await page.getByRole("button", { name: /^Completed/ }).click();
    await expect(page.locator('[data-lifeos-task-row="true"][data-lifeos-task-completed="true"]', { hasText: title }).filter({ visible: true })).toHaveCount(1);
  });

  test("a class card paces work due this week", async ({ page }) => {
    await page.goto("/?view=todo", { waitUntil: "networkidle" });
    await openTaskLists(page);
    const classList = page.locator('[data-list-kind="class"]').first();
    await expect(classList).toBeVisible();
    const title = uniqueTitle("E2E problem set");
    const entry = classList.getByRole("textbox", { name: /^Add task to / });
    await entry.fill(title);
    await entry.press("Enter");
    await page.getByRole("button", { name: `Options for ${title}` }).click();
    const tomorrow = await page.evaluate(() => {
      const date = new Date();
      date.setDate(date.getDate() + 1);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    });
    await page.getByLabel("Task due date").fill(tomorrow);
    await page.getByLabel("Estimated minutes").fill("90");
    await page.getByRole("button", { name: "Save details" }).click();
    const pacing = classList.locator(".simple-todo-view_pacing");
    await expect(pacing).toContainText(/\d+ due this week/);
    await expect(pacing).toContainText(/h left|m left/);
  });

  test("queues a task while offline and syncs it when the connection returns", async ({ page, context, browser, baseURL }) => {
    const title = uniqueTitle("E2E offline");
    await page.goto("/?view=todo");
    await openTaskLists(page);
    await expectTodoSaved(page);

    await context.setOffline(true);
    const entry = page.getByRole("textbox", { name: "Add task to Personal" });
    await entry.fill(title);
    await entry.press("Enter");

    // The task appears immediately from the local queue, before any server write.
    await expect(page.locator('[data-lifeos-task-row="true"]', { hasText: title })).toBeVisible();
    await expect(page.getByRole("button", { name: /Retry task sync\. All changes saved/ })).toHaveCount(0);

    await context.setOffline(false);
    await page.getByRole("button", { name: /^Retry task sync/ }).click();
    await expectTodoSaved(page);

    // A second device (a fresh browser context) sees the synced task.
    const otherDevice = await browser.newContext({ ...devices["iPhone 15"], baseURL });
    const other = await otherDevice.newPage();
    await startInApp(other);
    await other.goto("/?view=todo");
    await openTaskLists(other);
    await expect(other.locator('[data-lifeos-task-row="true"]', { hasText: title })).toBeVisible({ timeout: 15_000 });
    await otherDevice.close();
  });

  test("Joel's list is there on any device after picking his profile, apart from Josh's", async ({ page, browser, baseURL }) => {
    const title = uniqueTitle("Joel groceries");
    await page.addInitScript(() => localStorage.setItem("lifeos.personal-profile.v1", "joel"));
    await page.goto("/", { waitUntil: "networkidle" });
    await openMoreScreen(page, "To Do");
    const entry = page.getByRole("textbox", { name: "Add task to Personal" });
    await entry.fill(title);
    await entry.press("Enter");
    await expectTodoSaved(page);

    // A computer that has never opened LifeOS: it starts on Josh, then picks Joel.
    const device = await browser.newContext({ ...devices["iPhone 15"], baseURL, serviceWorkers: "block" });
    const other = await device.newPage();
    await startInApp(other);
    await other.goto("/", { waitUntil: "networkidle" });
    await openMoreScreen(other, "To Do");
    await expectTodoSaved(other);
    const row = other.locator('[data-lifeos-task-row="true"]', { hasText: title });
    await expect(row).toHaveCount(0);
    await other.locator(".profile-corner").getByRole("button").click();
    await other.getByRole("dialog", { name: "Profiles" }).getByRole("button", { name: "Switch" }).click();
    await other.getByRole("dialog", { name: "Who are you?" }).getByRole("button", { name: /^Joel/ }).click();
    await expect(row).toBeVisible({ timeout: 15_000 });
    await other.getByRole("button", { name: `Mark ${title} complete` }).click();
    await expect(page.locator('[data-lifeos-task-row="true"][data-lifeos-task-completed="false"]', { hasText: title })).toHaveCount(0, { timeout: 15_000 });
    await device.close();
  });

  test("keeps each list's unsent draft when switching lists", async ({ page }) => {
    await page.goto("/?view=todo");
    await openTaskLists(page);
    const personal = page.getByRole("textbox", { name: "Add task to Personal" });
    await personal.fill("E2E draft that is not sent");

    const picker = page.locator(".todo-mobile-menu");
    await picker.getByRole("button", { name: "Completed", exact: false }).click();
    await picker.getByRole("button", { name: "Personal", exact: true }).click();

    await expect(page.getByRole("textbox", { name: "Add task to Personal" })).toHaveValue("E2E draft that is not sent");
  });
});
