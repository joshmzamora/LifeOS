import { randomUUID } from "node:crypto";
import { devices, type APIRequestContext, type Page } from "@playwright/test";
import { expect, openDocument, openMoreScreen, openTaskLists, expectTodoSaved, test, uniqueTitle, startInApp } from "./fixtures";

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
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const pacing = classList.locator(".simple-todo-view_pacing");
    await expect(pacing).toContainText(/\d+ due this week/);
    await expect(pacing).toContainText(/h left|m left/);

    await expect(page.getByText("Task saved.")).toBeVisible();
    await page.getByRole("button", { name: "Close task options" }).click();
    const edit = classList.getByRole("button", { name: `Edit ${title}`, exact: true });
    const date = edit.locator(".todo-task-due");
    await expect(date).toBeVisible();
    expect(await edit.evaluate((el: HTMLElement) => el.offsetHeight)).toBeGreaterThanOrEqual(44);
    await date.tap();
    const editor = classList.getByRole("textbox", { name: "Task name" });
    await expect(editor).toHaveValue(title);
    await editor.press("Escape");
    await expect(edit).toBeVisible();
    await expect(classList.getByRole("button", { name: `Mark ${title} complete` })).toBeVisible();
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

  test("a failed editor download can be retried without losing a task draft", async ({ page }) => {
    await page.goto("/?view=todo");
    await openTaskLists(page);
    const entry = page.getByRole("textbox", { name: "Add task to Personal" });
    await entry.fill("Keep this draft");
    await entry.blur();
    const scripts = "**/_next/static/chunks/*.js";
    await page.route(scripts, route => route.abort());
    await page.getByRole("button", { name: "Open document" }).tap();
    await expect(page.getByText("Couldn’t open the document.")).toBeVisible();
    await page.unroute(scripts);
    await page.getByRole("button", { name: "Try again", exact: true }).tap();
    await expect(page.getByRole("textbox", { name: "Document body" })).toBeVisible();
    await page.locator("summary", { hasText: "File" }).click();
    await page.getByRole("button", { name: "Open task lists" }).click();
    await expect(entry).toHaveValue("Keep this draft");
  });

  test("the Track shortcut returns to the same draft in one tap", async ({ page }) => {
    await page.goto("/?view=todo");
    await openTaskLists(page);
    const entry = page.getByRole("textbox", { name: "Add task to Personal" });
    await entry.fill("Unsent draft");
    await entry.blur();
    await page.evaluate(() => window.dispatchEvent(new Event("lifeos:open-track")));
    await expect(page.getByRole("region", { name: "Daily tracking" })).toBeVisible();
    await page.getByRole("button", { name: "Back to tasks" }).tap();
    await expect(entry).toBeVisible();
    await expect(entry).toHaveValue("Unsent draft");
    await expect(page.getByRole("region", { name: "Daily tracking" })).toHaveCount(0);
  });

  test("keeps an unsent draft while the document is open", async ({ page }) => {
    await page.goto("/?view=todo");
    await openTaskLists(page);
    const personal = page.getByRole("textbox", { name: "Add task to Personal" });
    await personal.fill("One\nTwo");
    await openDocument(page);
    await expect(personal).toBeHidden();
    await page.locator("summary", { hasText: "File" }).click();
    await page.getByRole("button", { name: "Open task lists" }).click();
    await expect(personal).toHaveValue("One\nTwo");
  });

  test("typed notes survive every way of closing the task sheet, and its margin does not close it", async ({ page, request }) => {
    const other = otherDevice(request);
    const name = uniqueTitle("sheet").replace(" ", "-");
    await other.save("create", name, { title: name, notes: "LifeOS list: personal\nold" });
    await page.goto("/?view=todo");
    await openTaskLists(page);
    const options = page.getByRole("button", { name: `Options for ${name}` });
    await options.click();
    const sheet = page.locator("dialog.simple-todo-view_taskActions[open]");
    const notes = sheet.getByLabel("Task notes");
    await notes.fill("A paragraph");
    await page.waitForTimeout(900);
    const box = (await sheet.boundingBox())!;
    await page.mouse.click(box.x + 8, box.y + box.height / 2);
    await expect(notes).toHaveValue("A paragraph");
    const question = sheet.getByRole("heading", { name: "Save your changes?" });
    const outside = () => page.mouse.click(box.x + box.width / 2, 5);
    for (const leave of [outside, () => page.keyboard.press("Escape"), () => sheet.getByRole("button", { name: "Close task options" }).click()]) {
      await leave();
      await expect(question).toBeVisible();
      await sheet.getByRole("button", { name: "Keep editing" }).click();
      await expect(notes).toHaveValue("A paragraph");
    }
    await outside();
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expectTodoSaved(page);
    expect(await other.notes(name)).toBe("LifeOS list: personal\nA paragraph");

    // Another device deletes the task while its notes are being typed.
    await options.click();
    await notes.fill("A second paragraph");
    await other.save("delete", name, {});
    await expect(sheet.getByText("This task was deleted on another device.")).toBeVisible({ timeout: 15_000 });
    await expect(notes).toHaveValue("A second paragraph");
    await sheet.getByRole("button", { name: "Restore task" }).click();
    await expect(sheet.getByText("Task restored.")).toBeVisible();
    await expect.poll(() => other.notes(name)).toBe("LifeOS list: personal\nA second paragraph");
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

/** Josh's list as another device sees it, and a way to cut this page off from it. */
function otherDevice(request: APIRequestContext) {
  const headers = { "x-lifeos-profile": "josh", "x-lifeos-workspace": "22222222-2222-4222-8222-222222222222" };
  return {
    save: async (kind: string, taskId: string, patch: object) => {
      expect((await request.post("/api/shared-todos", { headers, data: { id: randomUUID(), taskId, kind, patch } })).ok()).toBe(true);
    },
    notes: async (taskId: string) => {
      const { tasks } = await (await request.get("/api/shared-todos", { headers })).json() as { tasks: { id: string; notes?: string }[] };
      return tasks.find(task => task.id === taskId)?.notes;
    },
  };
}
async function connection(page: Page) {
  let down = false;
  await page.routeWebSocket(/shared-todos/, socket => socket.close());
  await page.route("**/api/shared-todos", route => down ? route.abort() : route.continue());
  return {
    lose: () => { down = true; },
    restore: async () => {
      down = false;
      await page.getByRole("button", { name: /^Retry task sync/ }).click();
      await expectTodoSaved(page);
    },
  };
}

test.describe("To Do on a device that missed another's changes", () => {
  test("a list change keeps newer notes, and a notes change keeps the newer list", async ({ page, request }) => {
    const other = otherDevice(request);
    const net = await connection(page);
    const name = uniqueTitle("stale").replace(" ", "-");
    for (const n of [1, 2]) await other.save("create", `${name}-${n}`, { title: `${name} T${n}`, notes: "LifeOS list: personal\nold" });
    await other.save("create", `${name}-3`, { title: `${name} T3`, notes: `LifeOS list: personal:${name}` });
    await page.goto("/?view=todo");
    await openTaskLists(page);
    await expect(page.locator('[data-lifeos-task-row="true"]', { hasText: `${name} T2` })).toBeVisible();
    await expectTodoSaved(page);

    net.lose();
    await other.save("update", `${name}-1`, { notes: "LifeOS list: personal\nold\nLong essay" });
    await other.save("update", `${name}-2`, { notes: `LifeOS list: personal:${name}\nold` });
    const saveDetails = async (title: string, change: () => Promise<unknown>) => {
      await page.getByRole("button", { name: `Options for ${title}` }).click();
      await change();
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByText("Task saved.")).toBeVisible();
      await page.getByRole("button", { name: "Close task options" }).click();
      await expect(page.locator(".simple-todo-view_taskActions")).toHaveCount(0);
    };
    await saveDetails(`${name} T1`, () => page.getByLabel("Task list").selectOption(`personal:${name}`));
    await saveDetails(`${name} T2`, () => page.getByLabel("Task notes").fill("typed"));
    await net.restore();

    expect(await other.notes(`${name}-1`)).toBe(`LifeOS list: personal:${name}\nold\nLong essay`);
    expect(await other.notes(`${name}-2`)).toBe(`LifeOS list: personal:${name}\ntyped`);
  });

  test.describe("computer", () => {
    test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });
    test("a drag keeps the other tasks' newer notes and lists", async ({ page, request }) => {
      const other = otherDevice(request);
      const net = await connection(page);
      const name = uniqueTitle("drag").replace(" ", "-");
      const list = `LifeOS list: personal:${name}`;
      for (const n of [1, 2, 3]) await other.save("create", `${name}-${n}`, { title: `${name} T${n}`, notes: `${list}\nold ${n}` });
      await page.goto("/?view=todo");
      const row = (text: string) => page.locator('[data-lifeos-task-row="true"]', { hasText: text }).filter({ visible: true });
      await expect(row(`${name} T3`)).toBeVisible();
      await expectTodoSaved(page);

      net.lose();
      await other.save("update", `${name}-1`, { notes: `${list}\nLong essay` });
      await other.save("update", `${name}-2`, { notes: "LifeOS list: personal\nold 2" });
      // Grab the row's edge: pressing the title for half a second opens the task instead.
      await row(`${name} T3`).dragTo(row(`${name} T1`), { sourcePosition: { x: 4, y: 6 } });
      await expect(row(name).first()).toContainText("T3");
      await net.restore();

      expect(await other.notes(`${name}-1`)).toBe(`LifeOS order: 2000\n${list}\nLong essay`);
      expect(await other.notes(`${name}-2`)).toBe("LifeOS list: personal\nold 2");
      await expect(page.getByRole("region", { name: `${name} list` }).locator('[data-lifeos-task-row="true"]').first()).toContainText("T3");
    });
  });
});
