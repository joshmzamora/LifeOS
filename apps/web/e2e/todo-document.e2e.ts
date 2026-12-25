import { devices } from "@playwright/test";
import { expect, openDocument, test, uniqueTitle, startInApp } from "./fixtures";

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => localStorage.setItem("lifeos.personal-profile.v1", "none"));
});

test("opens a writing page, formats text, and keeps the document after reload", async ({ page }) => {
  await page.goto("/?view=todo");
  await openDocument(page);
  // The toolbar scrolls sideways; the page itself must not run off the phone.
  const paper = (await page.locator(".doc-paper").boundingBox())!;
  expect(paper.x + paper.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  const body = page.getByRole("textbox", { name: "Document body" });
  const title = uniqueTitle("Semester notes");
  await page.getByLabel("Document title").fill(title);
  await body.fill("Physics review");
  await page.getByLabel("Paragraph style").selectOption("1");
  await expect(body.locator("h1")).toHaveText("Physics review");
  await body.press("End");
  await body.press("Enter");
  await page.getByRole("button", { name: "Checklist", exact: true }).click();
  await page.keyboard.type("Review chapter six");
  await body.getByRole("checkbox").check();
  await expect(page.getByRole("button", { name: "Document sync: Saved", exact: true })).toBeVisible();
  await page.reload();
  await openDocument(page);
  await expect(page.getByLabel("Document title")).toHaveValue(title);
  await expect(body.locator("h1")).toHaveText("Physics review");
  await expect(body.getByRole("checkbox")).toBeChecked();
  await expect(body).toContainText("Review chapter six");
});

test("merges an offline edit with a linked device and isolates a fresh workspace", async ({ page, context, browser, baseURL }) => {
  await page.goto("/?view=todo");
  await openDocument(page);
  const body = page.getByRole("textbox", { name: "Document body" });
  const saved = page.getByRole("button", { name: "Document sync: Saved", exact: true });
  await body.fill("Shared draft");
  await expect(saved).toBeVisible();
  const linked = await browser.newContext({ ...devices["iPhone 15"], baseURL, storageState: await context.storageState() });
  const second = await linked.newPage();
  await startInApp(second);
  try {
    await second.goto("/?view=todo");
    await openDocument(second);
    const other = second.getByRole("textbox", { name: "Document body" });
    await expect(other).toHaveText("Shared draft");
    await context.setOffline(true);
    await body.press("End");
    await page.keyboard.type(" phone edit");
    await other.press("Home");
    await second.keyboard.type("Laptop edit ");
    await expect(second.getByRole("button", { name: "Document sync: Saved", exact: true })).toBeVisible();
    await context.setOffline(false);
    await expect(body).toContainText("Laptop edit");
    await expect(other).toContainText("phone edit", { timeout: 15000 });
    await expect(saved).toBeVisible();
  } finally { await linked.close(); }
  const separate = await browser.newContext({ ...devices["iPhone 15"], baseURL });
  try {
    const fresh = await separate.newPage();
    await startInApp(fresh);
    await fresh.addInitScript(() => localStorage.setItem("lifeos.personal-profile.v1", "none"));
    await fresh.goto("/?view=todo");
    await openDocument(fresh);
    await expect(fresh.getByRole("button", { name: "Document sync: Saved", exact: true })).toBeVisible();
    await expect(fresh.getByRole("textbox", { name: "Document body" })).toHaveText("");
  } finally { await separate.close(); }
});

test("keeps words typed in a line that a linked device restyled, whichever syncs first", async ({ page, context, browser, baseURL }) => {
  await page.goto("/?view=todo");
  await openDocument(page);
  const body = page.getByRole("textbox", { name: "Document body" });
  const saved = page.getByRole("button", { name: "Document sync: Saved", exact: true });
  await body.fill("Plan");
  await body.press("Enter");
  await page.keyboard.type("Essay");
  await expect(saved).toBeVisible();
  const linked = await browser.newContext({ ...devices["iPhone 15"], baseURL, storageState: await context.storageState() });
  const second = await linked.newPage();
  await startInApp(second);
  try {
    await second.goto("/?view=todo");
    await openDocument(second);
    const other = second.getByRole("textbox", { name: "Document body" });
    const otherSaved = second.getByRole("button", { name: "Document sync: Saved", exact: true });
    await expect(other).toContainText("Essay");

    // The restyled line reaches the Worker before the words.
    await context.setOffline(true);
    await body.getByText("Plan", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" for Friday");
    await other.getByText("Plan", { exact: true }).click();
    await second.getByLabel("Paragraph style").selectOption("1");
    await expect(otherSaved).toBeVisible();
    await context.setOffline(false);
    for (const text of [body, other]) {
      await expect(text.getByText("for Friday")).toHaveCount(1, { timeout: 15000 });
      await expect(text.locator("h1")).toHaveText("Plan");
    }

    // The words reach the Worker first, and their own device already shows Saved.
    await linked.setOffline(true);
    await other.getByText("Essay", { exact: true }).click();
    await second.getByRole("button", { name: "Checklist", exact: true }).click();
    await expect(other.getByRole("checkbox")).toHaveCount(1);
    await body.getByText("Essay", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" on Monday");
    await expect(saved).toBeVisible();
    await linked.setOffline(false);
    for (const text of [other, body]) {
      await expect(text.getByRole("checkbox")).toHaveCount(1, { timeout: 15000 });
      await expect(text.getByText("on Monday")).toHaveCount(1, { timeout: 15000 });
      await expect(text.getByText("for Friday")).toHaveCount(1);
      await expect(text.getByRole("paragraph").filter({ hasText: "Essay" })).toHaveCount(1);
    }
    await expect(saved).toBeVisible();
    await expect(otherSaved).toBeVisible();
    await page.reload();
    await openDocument(page);
    await expect(body.getByText("on Monday")).toHaveCount(1);
  } finally { await linked.close(); }
});

test("restores saved task text and completion once into an existing draft", async ({ page }) => {
  await page.goto("/?view=todo");
  await openDocument(page);
  const body = page.getByRole("textbox", { name: "Document body" });
  await body.fill("My existing draft");
  const saved = page.getByRole("button", { name: "Document sync: Saved", exact: true });
  await expect(saved).toBeVisible();
  const workspace = await page.evaluate(() => localStorage.getItem("lifeos.profile-workspace.none.v1"));
  expect(workspace).toBeTruthy();
  await page.goto("about:blank");
  for (const [index, title] of ["Lab report", "Problem set"].entries()) {
    const result = await page.request.post("/api/shared-todos", {
      headers: { "x-lifeos-profile": "none", "x-lifeos-workspace": workspace! },
      data: { id: "op-" + index, taskId: "task-" + index, kind: "create", patch: {
        title, notes: "LifeOS list: personal:Coursework\nLine one\nLine two", completed: index === 1,
      } },
    });
    expect(result.ok()).toBe(true);
  }
  await page.goto("/?view=todo");
  await openDocument(page);
  await expect(body.getByText("Lab report", { exact: true })).toHaveCount(1);
  await expect(body.getByText("Coursework", { exact: true })).toBeVisible();
  await expect(body.getByText("Completed", { exact: true })).toBeVisible();
  await expect(body.getByText("Problem set", { exact: true })).toHaveCount(1);
  await expect(body.getByRole("checkbox", { checked: true })).toHaveCount(1);
  await expect(body).toContainText("My existing draft");
  await expect(body).toContainText("Line two");
  await expect(saved).toBeVisible();
  await body.fill("I replaced the imported text");
  await expect(saved).toBeVisible();
  await page.reload();
  await openDocument(page);
  await expect(saved).toBeVisible();
  await expect(body).toHaveText("I replaced the imported text");
});
