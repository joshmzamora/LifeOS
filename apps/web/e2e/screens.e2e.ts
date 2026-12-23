import type { Page } from "@playwright/test";
import { expect, openDockTab, openMoreScreen, test } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { configurable: true, value: true }));
});

/** One finger from the left edge to `to`, resting there before it lifts so only distance counts. */
async function swipeFromEdge(page: Page, to: number, start?: string) {
  await page.evaluate(async ([x, selector]) => {
    const target = selector ? document.querySelector(selector)! : document.elementFromPoint(8, 400)!;
    const send = (type: string, clientX: number) => target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, pointerType: "touch", clientX, clientY: 400,
    }));
    const frame = () => new Promise(requestAnimationFrame);
    send("pointerdown", 8);
    for (let step = 1; step <= 12; step += 1) { send("pointermove", 8 + (x - 8) * step / 12); await frame(); }
    await new Promise((resolve) => setTimeout(resolve, 150));
    send("pointerup", x);
  }, [to, start] as const);
}
const heading = (page: Page, name: string) => page.getByRole("heading", { name, level: 1 });
const settled = (page: Page) => expect(page.locator("html[data-lifeos-move]")).toHaveCount(0);

test("a full screen opens over the tab, and swiping back uncovers it where it was", async ({ page }) => {
  await page.goto("/");
  await openDockTab(page, "Chores");
  const roommates = page.locator(".simple-person > summary");
  await expect(roommates.first()).toBeVisible();
  for (const roommate of await roommates.all()) await roommate.click();
  const workspace = page.locator(".workspace");
  await workspace.evaluate((element) => element.scrollTo(0, 200));
  const depth = await workspace.evaluate((element) => element.scrollTop);
  expect(depth).toBeGreaterThan(0);

  // The profile button leaves with the top of the page, so this is how a link in the page opens one.
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("lifeos:open-screen", { detail: { view: "settings" } })));
  await expect(heading(page, "Settings")).toBeVisible();
  await settled(page);

  await swipeFromEdge(page, 50);
  await settled(page);
  await expect(heading(page, "Settings")).toBeVisible();

  await swipeFromEdge(page, 280);
  await settled(page);
  await expect(heading(page, "Chores")).toBeVisible();
  expect(await workspace.evaluate((element) => element.scrollTop)).toBe(depth);

  // Every slide ends, so the page keeps taking taps. At the top, the button is back.
  await workspace.evaluate((element) => element.scrollTo(0, 0));
  await openMoreScreen(page, "Settings");
  await settled(page);
  await page.getByRole("button", { name: "Back" }).click();
  await settled(page);
  await expect(heading(page, "Chores")).toBeVisible();
});

test("a swipe right after an abandoned one goes back one screen, not two", async ({ page }) => {
  await page.goto("/");
  for (const tab of ["Dining", "Chores"] as const) { await openDockTab(page, tab); await expect(heading(page, tab)).toBeVisible(); }
  await openMoreScreen(page, "Settings");
  await settled(page);
  await swipeFromEdge(page, 50);
  await swipeFromEdge(page, 50);
  await settled(page);
  await expect(heading(page, "Settings")).toBeVisible();
  await swipeFromEdge(page, 50);
  await swipeFromEdge(page, 280);
  await settled(page);
  await expect(heading(page, "Chores")).toBeVisible();
  await swipeFromEdge(page, 280);
  await swipeFromEdge(page, 280);
  await settled(page);
  await expect(heading(page, "Events")).toBeVisible();
});

test("a tap during a slide reaches what is under it", async ({ page }) => {
  await page.goto("/");
  await openMoreScreen(page, "Settings");
  await settled(page);
  const dining = await page.locator(".mobile-nav-wrap").getByRole("button", { name: "Dining", exact: true }).boundingBox();
  await page.getByRole("button", { name: "Back" }).click();
  await page.waitForTimeout(120);
  await page.touchscreen.tap(dining!.x + dining!.width / 2, dining!.y + dining!.height / 2);
  await expect(heading(page, "Dining")).toBeVisible();

  // The same right after letting go of a swipe.
  await openMoreScreen(page, "Settings");
  await settled(page);
  await swipeFromEdge(page, 280);
  await page.touchscreen.tap(dining!.x + dining!.width / 2 - 75, dining!.y + dining!.height / 2);
  await expect(heading(page, "Chores")).toBeVisible();
});

test("a swipe can start on a text field, which reaches the edge in To Do", async ({ page }) => {
  await page.goto("/");
  await openMoreScreen(page, "To Do");
  await expect(heading(page, "To Do")).toBeVisible();
  await settled(page);
  await swipeFromEdge(page, 280, ".workspace .lifeos-more-screen input");
  await expect(heading(page, "Events")).toBeVisible();
});

test("swiping back walks through the tabs, Gym and Dining included", async ({ page }) => {
  await page.goto("/");
  await expect(heading(page, "Events")).toBeVisible();
  for (const tab of ["Dining", "Gym"] as const) { await openDockTab(page, tab); await expect(heading(page, tab)).toBeVisible(); }
  for (const tab of ["Dining", "Events", "Events"]) {
    await swipeFromEdge(page, 280);
    await settled(page);
    await expect(heading(page, tab)).toBeVisible();
  }
});

test("a keyboard arriving after focus reveals the covered task search", async ({ page }) => {
  await page.goto("/?view=todo");
  const search = page.getByRole("searchbox", { name: "Search tasks" });
  await search.focus();
  // Let the focus-only check expire before simulating the keyboard resizing the viewport.
  await page.waitForTimeout(250);
  await search.evaluate(field => {
    field.scrollIntoView = () => { field.dataset.revealed = "true"; };
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, "height", { configurable: true, value: field.getBoundingClientRect().top - 4 });
    viewport.dispatchEvent(new Event("resize"));
  });
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-keyboard", "true");
  await expect(search).toHaveAttribute("data-revealed", "true");
});
