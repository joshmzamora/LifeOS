import type { Browser, Page } from "@playwright/test";
import { expect, openDockTab, openMoreScreen, startInApp, test, uniqueTitle } from "./fixtures";
import { STAT_SCREENS, STAT_USES, type PodStats, type StatsChange } from "../src/lib/stats/pod-stats";

/** Another phone, as someone who hasn't seen the note there. The specs before this one count nobody. */
async function phone(browser: Browser, person: "joel" | "arav"): Promise<{ page: Page; sent: string[]; learned: Promise<unknown> }> {
  const page = await (await browser.newContext({ serviceWorkers: "block" })).newPage();
  await page.addInitScript((id) => {
    localStorage.setItem("lifeos.personal-profile.v1", id);
    if (localStorage.getItem("test.started") === null) localStorage.setItem("test.started", "1");
    else return;
    localStorage.setItem("test.forget", "1");
  }, person);
  await startInApp(page);
  await page.addInitScript((id) => {
    if (localStorage.getItem("test.forget") === null) return;
    localStorage.removeItem("test.forget");
    localStorage.removeItem(`pod.stats.v1.${id}`);
  }, person);
  await page.route(/\/api\/(events\/dallas|upcoming\/events|integrations\/utd)/, (route) => route.fulfill({ status: 503, json: { error: "stubbed in e2e" } }));
  const sent: string[] = [];
  page.on("request", (request) => { if (request.url().endsWith("/api/pod-stats") && request.method() === "POST") sent.push(request.postData() ?? ""); });
  const learned = page.waitForResponse((response) => response.url().endsWith("/api/pod-stats") && response.request().method() === "GET", { timeout: 30_000 });
  return { page, sent, learned };
}
const note = (page: Page) => page.getByRole("status").filter({ hasText: "Pod now counts which screens" });
/** Long enough to be a visit. */
const stay = (page: Page) => page.waitForTimeout(1_300);
async function openStats(page: Page) {
  await openMoreScreen(page, "Settings");
  await page.getByRole("button", { name: "Pod stats" }).click();
  await expect(page.getByRole("heading", { name: "Pod stats" })).toBeVisible();
}
const card = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
/** What the Worker has for someone, over all days. */
async function saved(page: Page, person: "joel" | "arav"): Promise<Record<string, number>> {
  const stats = await page.evaluate(async (id) => (await fetch("/api/pod-stats", { headers: { "x-lifeos-workspace": "e2e-reader-000", "x-lifeos-profile": id } })).json(), person) as PodStats;
  const total: Record<string, number> = {};
  for (const day of Object.values(stats.people[person]?.days ?? {})) for (const [name, count] of Object.entries(day)) total[name] = (total[name] ?? 0) + count;
  return total;
}

test("each person is told once, and only then Pod counts the screens they open", async ({ browser }) => {
  const { page, sent, learned } = await phone(browser, "joel");
  await page.goto("/", { waitUntil: "networkidle" });
  await learned;
  // It comes with the next screen, so nothing moves on the one being read.
  await expect(note(page)).toHaveCount(0);
  await openDockTab(page, "Dining");
  await expect(note(page)).toBeVisible();
  await stay(page);
  // The rest of the screen works as usual meanwhile, and Tide has no room for it.
  await openDockTab(page, "Tide");
  await expect(note(page)).toHaveCount(0);
  await openDockTab(page, "Chores");
  await stay(page);
  expect(sent).toEqual([]);
  await note(page).getByRole("button", { name: "OK" }).click();
  await expect(note(page)).toHaveCount(0);
  await expect.poll(() => sent).toEqual([JSON.stringify({ kind: "told" })]);

  await openDockTab(page, "Dining");
  await stay(page);
  await openDockTab(page, "Events");
  await openDockTab(page, "Gym");
  await stay(page);
  await page.reload({ waitUntil: "networkidle" });
  await stay(page);
  await openStats(page);
  await stay(page);
  const lines = card(page, "Joel").getByRole("list", { name: "Screens opened" }).getByRole("listitem");
  await expect(lines.filter({ hasText: /^Gym1$/ })).toHaveCount(1);
  await expect(lines.filter({ hasText: /^Dining1$/ })).toHaveCount(1);
  await expect(card(page, "Joel")).toContainText("Used on 1 day");
  await expect(page.getByRole("region", { name: "Nobody has opened these" })).toContainText("Counting began");
  await expect(card(page, "Arav")).toContainText("Not counted yet");
  // Settings and this page may have been sent by now too. Nothing else is there.
  expect(Object.keys(await saved(page, "joel")).filter((name) => name !== "settings" && name !== "stats").sort()).toEqual(["dining", "gym"]);

  // Back leads to Settings, and the other phone knows.
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  const other = await phone(browser, "joel");
  await other.page.goto("/", { waitUntil: "networkidle" });
  await other.learned;
  await openDockTab(other.page, "Dining");
  await stay(other.page);
  await expect(note(other.page)).toHaveCount(0);
  await other.page.context().close();
  await page.context().close();
});

test("only names, days and numbers are sent, and counting can be turned off and deleted", async ({ browser }) => {
  const { page, sent, learned } = await phone(browser, "arav");
  await page.goto("/", { waitUntil: "networkidle" });
  await learned;
  await openDockTab(page, "Chores");
  await note(page).getByRole("button", { name: "See the counts" }).click();
  await expect(card(page, "Arav")).toContainText("Nothing here yet.");
  const toggle = page.getByRole("switch", { name: "Count my screens" });
  await expect(toggle).toBeChecked();

  // Type in all the places people type.
  const secret = uniqueTitle("Secret");
  await openDockTab(page, "Events");
  await page.getByRole("button", { name: "Search events" }).click();
  await page.keyboard.type(secret);
  await openMoreScreen(page, "To Do");
  const entry = page.getByRole("textbox", { name: /add/i }).first();
  await entry.fill(secret);
  await entry.press("Enter");
  await expect(page.getByText(secret).first()).toBeVisible();
  await openDockTab(page, "Chores");
  await page.getByRole("button", { name: "Add a chore" }).click();
  await page.getByRole("textbox", { name: "Chore name" }).fill(secret);
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("region", { name: "Your chores" }).locator(".simple-check").first().click();
  await stay(page);
  // Back to the top, where the profile button is.
  await openDockTab(page, "Chores");
  await openStats(page);
  await expect(card(page, "Arav").getByRole("list", { name: "Features used" })).toContainText("Checking off chores1");
  await expect(card(page, "Arav").getByRole("list", { name: "Features used" })).toContainText("Adding tasks1");
  const names = new Set([...Object.keys(STAT_SCREENS), ...Object.keys(STAT_USES)]);
  for (const body of sent) {
    expect(body).not.toContain("Secret");
    const change = JSON.parse(body) as StatsChange;
    if (change.kind !== "count") { expect(Object.keys(change)).toEqual(["kind"]); continue; }
    expect(Object.keys(change).sort()).toEqual(["days", "id", "kind", "round"]);
    for (const [day, counts] of Object.entries(change.days)) {
      expect(day).toMatch(/^\d{4}-\d\d-\d\d$/);
      for (const [name, count] of Object.entries(counts)) { expect(names).toContain(name); expect(Number.isInteger(count)).toBe(true); }
    }
  }

  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(card(page, "Arav")).toContainText("Counting is off.");
  const before = await saved(page, "arav");
  await openDockTab(page, "Gym");
  await stay(page);
  await openDockTab(page, "Dining");
  await stay(page);
  await page.reload({ waitUntil: "networkidle" });
  await openStats(page);
  await expect(toggle).not.toBeChecked();
  expect(await saved(page, "arav")).toEqual(before);

  await page.getByRole("button", { name: "Delete my counts" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  expect(await saved(page, "arav")).toEqual(before);
  await page.getByRole("button", { name: "Delete my counts" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Your counts are deleted.")).toBeVisible();
  await expect(card(page, "Arav").getByRole("list")).toHaveCount(0);
  expect(await saved(page, "arav")).toEqual({});
  await page.context().close();
});

test("a guest has no stats, and offline the page says so and tries again", async ({ browser, page }) => {
  const guest = await (await browser.newContext({ serviceWorkers: "block" })).newPage();
  await guest.addInitScript(() => { localStorage.setItem("pod.front-door.v1", "1"); localStorage.setItem("lifeos.personal-profile.v1", "none"); });
  let asked = 0;
  await guest.route("**/api/pod-stats", (route) => { asked += 1; return route.continue(); });
  await guest.goto("/?view=settings", { waitUntil: "networkidle" });
  await expect(guest.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(guest.getByRole("button", { name: "Pod stats" })).toHaveCount(0);
  await guest.waitForTimeout(6_500);
  expect(asked).toBe(0);
  await guest.context().close();

  await page.route("**/api/pod-stats", (route) => route.abort());
  await page.goto("/?view=stats", { waitUntil: "networkidle" });
  await expect(page.getByText("The counts couldn’t load.")).toBeVisible();
  await page.unroute("**/api/pod-stats");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(card(page, "Josh")).toBeVisible();
});
