import { devices } from "@playwright/test";
import { expect, test, uniqueTitle } from "./fixtures";

test("opens a writing page, formats text, and keeps the document after reload", async ({ page }) => {
  await page.goto("/?view=todo");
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
  await expect(page.getByLabel("Document title")).toHaveValue(title);
  await expect(body.locator("h1")).toHaveText("Physics review");
  await expect(body.getByRole("checkbox")).toBeChecked();
  await expect(body).toContainText("Review chapter six");
});

test("merges an offline edit with a linked device and isolates a fresh workspace", async ({ page, context, browser, baseURL }) => {
  await page.goto("/?view=todo");
  const body = page.getByRole("textbox", { name: "Document body" });
  const saved = page.getByRole("button", { name: "Document sync: Saved", exact: true });
  await body.fill("Shared draft");
  await expect(saved).toBeVisible();
  const linked = await browser.newContext({ ...devices["iPhone 15"], baseURL, storageState: await context.storageState() });
  const second = await linked.newPage();
  try {
    await second.goto("/?view=todo");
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
    await fresh.goto("/?view=todo");
    await expect(fresh.getByRole("button", { name: "Document sync: Saved", exact: true })).toBeVisible();
    await expect(fresh.getByRole("textbox", { name: "Document body" })).toHaveText("");
  } finally { await separate.close(); }
});
