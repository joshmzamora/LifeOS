import type { Browser, Page } from "@playwright/test";
import { expect, savePreferences, startInApp, test, uniqueTitle } from "./fixtures";

/** Checking off a repeating private chore leaves one next round, whatever happens to the connection. */

const openChores = (page: Page) => page.goto("/?view=roommates", { waitUntil: "networkidle" });
const chore = (page: Page, title: string) => page.getByRole("list", { name: "Private chores for today" }).getByRole("button", { name: title });
const PENDING = /\/api\/proposals\/.*\/apply/;

async function add(page: Page, title: string) {
  await openChores(page);
  await page.getByRole("button", { name: "Add a chore" }).click();
  const form = page.getByRole("dialog", { name: "Add a chore" });
  await form.getByLabel("Chore name").fill(title);
  await form.getByRole("button", { name: "Just me" }).click();
  await form.getByRole("button", { name: "Weekly", exact: true }).click();
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(chore(page, title)).toBeVisible();
}

/** What the Worker holds for this chore. */
const saved = (page: Page, title: string) => page.evaluate(async (name) => {
  const response = await fetch("/api/data", { headers: { "x-lifeos-workspace": localStorage.getItem("lifeos.profile-workspace.josh.v1")! } });
  return ((await response.json()) as { tasks: Array<{ title: string; completed: boolean }> }).tasks
    .filter((task) => task.title === name).map((task) => task.completed ? "done" : "open").sort();
}, title);

/** Another device linked to the same private workspace. */
async function linkedDevice(browser: Browser, page: Page) {
  const context = await browser.newContext({ storageState: await page.context().storageState(), baseURL: new URL(page.url()).origin, serviceWorkers: "block" });
  const second = await context.newPage();
  await startInApp(second);
  await openChores(second);
  return second;
}

test("closing Pod while a check is saving never loses the next round", async ({ page }) => {
  const title = uniqueTitle("Towels");
  await add(page, title);
  let applied!: () => void;
  const reached = new Promise<void>((resolve) => { applied = resolve; });
  await page.route(PENDING, async (route) => { await route.fetch(); applied(); });
  await chore(page, title).click();
  await reached;
  const context = page.context();
  await page.close();

  const reopened = await context.newPage();
  await startInApp(reopened);
  await openChores(reopened);
  await expect(chore(reopened, title)).toHaveAttribute("aria-pressed", "true");
  expect(await saved(reopened, title)).toEqual(["done", "open"]);
});

test("a lost reply doesn't add the next round twice", async ({ page }) => {
  const title = uniqueTitle("Sheets");
  await add(page, title);
  let lost = false;
  await page.route(PENDING, async (route) => {
    if (lost) return route.continue();
    lost = true;
    await route.fetch();
    return route.abort();
  });
  await chore(page, title).click();
  await expect.poll(() => lost).toBe(true);
  await page.reload({ waitUntil: "networkidle" });
  await expect(chore(page, title)).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => saved(page, title)).toEqual(["done", "open"]);
});

test("a repeating chore checked offline stays checked and is saved with its next round", async ({ page }) => {
  const title = uniqueTitle("Mirror");
  await add(page, title);
  await page.context().setOffline(true);
  await chore(page, title).click();
  await expect(page.getByRole("region", { name: "Just you" }).locator("summary")).toContainText("Later");
  await expect(chore(page, title)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".chore-board_message")).toHaveCount(0);
  await page.context().setOffline(false);
  await expect.poll(() => saved(page, title), { timeout: 15_000 }).toEqual(["done", "open"]);
  await expect(chore(page, title)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".chore-board_message")).toHaveCount(0);
});

test("two linked devices finishing the same chore offline leave it done, with one next round", async ({ page, browser }) => {
  const title = uniqueTitle("Bins");
  await add(page, title);
  await expect.poll(() => saved(page, title)).toEqual(["open"]);
  const second = await linkedDevice(browser, page);
  await expect(chore(second, title)).toBeVisible();
  for (const device of [page, second]) {
    await device.context().setOffline(true);
    await chore(device, title).click();
    await expect(device.getByRole("region", { name: "Just you" }).locator("summary")).toContainText("Later");
  }
  for (const device of [page, second]) {
    const sent = device.waitForResponse(PENDING);
    await device.context().setOffline(false);
    await sent;
  }
  await expect.poll(() => saved(page, title)).toEqual(["done", "open"]);
  await expect(chore(second, title)).toHaveAttribute("aria-pressed", "true");
  await second.context().close();
});

test("Detailed saves two chores checked in quick succession, and says they are only yours", async ({ page }) => {
  await savePreferences(page, { choresLayout: "detailed" });
  await openChores(page);
  await expect(page.getByText("Only you see these, whoever’s name is on them.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "To share later" })).toBeVisible();
  const titles = [uniqueTitle("Alpha"), uniqueTitle("Bravo")];
  for (const title of titles) {
    await page.getByPlaceholder("Add a chore").fill(title);
    await page.getByPlaceholder("Add a chore").press("Enter");
    await expect(page.getByRole("button", { name: `Complete ${title}` })).toBeVisible();
  }
  await page.route("**/api/**", async (route) => { await new Promise((resolve) => setTimeout(resolve, 150)); await route.continue().catch(() => undefined); });
  for (const title of titles) await page.getByRole("button", { name: `Complete ${title}` }).click();
  for (const title of titles) await expect.poll(() => saved(page, title), { timeout: 15_000 }).toEqual(["done", "open"]);
});

test("Home keeps the next private round under Later", async ({ page }) => {
  const title = uniqueTitle("Water basil");
  await add(page, title);
  await chore(page, title).click();
  await expect.poll(() => saved(page, title)).toEqual(["done", "open"]);
  await page.goto("/?view=home");
  const mine = page.locator('[data-card="chores"]').getByRole("region", { name: "Just you" });
  await mine.locator("summary").click();
  await expect(mine.getByRole("list", { name: "Private chores for later" })).toContainText(title);
});
