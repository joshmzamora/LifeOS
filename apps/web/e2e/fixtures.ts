import { test as base, expect, type Locator, type Page, type Route } from "@playwright/test";

/**
 * Shared fixtures for the iPhone end-to-end suite.
 *
 * The app talks to the real local Worker and Durable Objects. Only third-party campus feeds
 * (UTD events, dining status, campus status) are stubbed, so runs are deterministic
 * and never depend on UTD's servers. Individual specs can override a route with `page.route`.
 */
export const test = base.extend<{ stubCampusFeeds: void }>({
  stubCampusFeeds: [async ({ page }, use) => {
    await startInApp(page);
    const unavailable = (route: Route) => route.fulfill({ status: 503, json: { error: "stubbed in e2e" } });
    await page.route("**/api/upcoming/events**", unavailable);
    await page.route("**/api/events/dallas", unavailable);
    await page.route("**/api/integrations/utd/events**", unavailable);
    await page.route("**/api/integrations/utd/campus-status**", unavailable);
    await page.route("**/api/integrations/utd/dining", unavailable);
    await page.route("**/api/integrations/utd/dining?**", unavailable);
    await page.route("**/api/integrations/utd/dining/menu**", unavailable);
    await use();
  }, { auto: true }],
});

export { expect };

/** A phone's browser opens the website first, and someone new is a guest (front-door.e2e.ts tests both).
 * These specs are Josh's phone unless they choose someone else, saved as choosing a name in Profiles does. */
export async function startInApp(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem("pod.front-door.v1", "1");
    if (localStorage.getItem("lifeos.personal-profile.v1") === null) localStorage.setItem("lifeos.personal-profile.v1", "josh");
    // Everyone here has seen the note about Pod stats; pod-stats.e2e.ts tests it.
    for (const id of ["josh", "joel", "arav"]) if (localStorage.getItem(`pod.stats.v1.${id}`) === null) localStorage.setItem(`pod.stats.v1.${id}`, JSON.stringify({ told: true, counting: false }));
  });
}

/** Unique per test run, because Josh's To Do list is one shared workspace across tests. */
export function uniqueTitle(label: string): string {
  return `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Saves Settings choices for Josh before the app loads. Tests of XP, splits and programs use the Detailed layouts. */
export async function savePreferences(page: Page, preferences: Record<string, unknown>): Promise<void> {
  await page.addInitScript((saved) => {
    const key = "lifeos.profile-state.josh.v1:lifeos.preferences";
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(saved));
  }, preferences);
}
export const DETAILED = { gymLayout: "detailed", choresLayout: "detailed" };

/** Press and hold, as a thumb does. */
export async function hold(page: Page, target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
}

/** Opens a dock destination the way a phone user does. */
export async function openDockTab(page: Page, name: "Events" | "Gym" | "Chores" | "Dining" | "Tide"): Promise<void> {
  await page.locator(".mobile-nav-wrap").getByRole("button", { name, exact: true }).click();
}

/** Opens one of Settings' rows. */
export async function openSettingsGroup(page: Page, name: "Customize the look" | "Tabs" | "Gym and Chores" | "Use Pod on another device" | "Lock with Face ID" | "Advanced"): Promise<void> {
  await page.locator(".settings-group > summary", { hasText: name }).click();
}

/** Opens a screen from the profile sheet. */
export async function openMoreScreen(page: Page, name: "To Do" | "Campus hours" | "Settings"): Promise<void> {
  await page.locator(".profile-corner").getByRole("button").click();
  await page.getByRole("dialog", { name: "Profiles" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
}

/** Waits for the To Do sync indicator to report that every change reached the Worker. */
export async function expectTodoSaved(page: Page): Promise<void> {
  await expect(page.getByRole("button", { name: /Retry task sync\. All changes saved/ })).toBeVisible({ timeout: 15_000 });
}

/** To Do opens on the shared task lists. */
export async function openTaskLists(page: Page) {
  await expect(page.getByRole("button", { name: "Open document" })).toBeVisible();
}

/** The private writing page behind the task lists. */
export async function openDocument(page: Page) {
  await page.getByRole("button", { name: "Open document" }).click();
}
