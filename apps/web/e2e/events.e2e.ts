import type { Page } from "@playwright/test";
import { expect, hold, test, uniqueTitle, startInApp } from "./fixtures";

// A Tuesday afternoon.
const NOW = new Date("2026-12-08T15:00:00-06:00");

function event(id: string, title: string, day: number, hour: number, more: Record<string, unknown> = {}) {
  const start = new Date(`2026-12-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00-06:00`);
  return {
    externalId: `e2e:${id}`, title, start: start.toISOString(), end: new Date(start.getTime() + 2 * 3_600_000).toISOString(),
    allDay: false, venue: "Legacy Hall", location: "Legacy Hall · Plano", miles: 8, url: `https://example.com/${id}`, sourceIds: ["visit-plano"], ingestionSource: "official", ...more,
  };
}
const CAMPUS = [
  event("ball", "E2E Comet Basketball", 10, 19, { sourceIds: ["comet-calendar"], free: true, venue: "Activity Center", miles: 0.1 }),
  event("notice", "E2E Canvas Training: Gradebook", 9, 10, { sourceIds: ["comet-calendar"] }),
];
const DALLAS = [
  event("trivia", "E2E Movie Trivia Night", 8, 19, { cost: "Free - RSVP" }),
  event("comic", "E2E Stand-up Comedy", 8, 20, { cost: "$25", venue: "Mic Drop" }),
  event("band", "E2E Live Music", 11, 20, { cost: "$10" }),
];

async function serve(page: Page, dallas: object[] = DALLAS) {
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/integrations/utd/events**", (route) => route.fulfill({ json: { events: CAMPUS } }));
  await page.route("**/api/events/dallas", (route) => route.fulfill({ json: { events: dallas } }));
}

test("Events leads with the best thing tonight, then the weekend, and leaves notices out", async ({ page }) => {
  await serve(page);
  await page.goto("/?view=upcoming");
  await expect(page.getByRole("heading", { name: "Events", level: 1 })).toBeVisible();
  const lead = page.locator(".event-poster[data-lead]");
  await expect(lead).toContainText("E2E Movie Trivia Night");
  await expect(lead).toContainText("Tonight · 7 PM");
  await expect(lead).toContainText("Legacy Hall · 8 mi · Free");
  await expect(page.locator("section", { has: page.getByRole("heading", { name: /^Also to(day|night)$/ }) })).toContainText("E2E Stand-up Comedy");
  await expect(page.locator("section", { has: page.getByRole("heading", { name: "This weekend" }) })).toContainText("E2E Live Music");
  await expect(page.getByText("Canvas Training")).toHaveCount(0);

  await page.getByRole("button", { name: "Campus", exact: true }).click();
  await expect(lead).toContainText("E2E Comet Basketball");
  await page.getByRole("button", { name: "All", exact: true }).click();
  await page.getByRole("button", { name: "Search events" }).click();
  await page.getByRole("searchbox", { name: "Search events" }).fill("stand-up");
  await expect(lead).toContainText("E2E Stand-up Comedy");
  await page.getByRole("searchbox", { name: "Search events" }).fill("nothing like it");
  await page.getByRole("button", { name: "Show everything" }).click();
  await expect(lead).toContainText("E2E Movie Trivia Night");
});

test("I'm in reaches the roommates, and the event goes to the calendar someone already has", async ({ page, browser }) => {
  // The suite is one shared place for every test, so this event needs its own name and id.
  const title = uniqueTitle("E2E Bowling Party");
  const dallas = [event(title.replaceAll(" ", "-"), title, 8, 19, { cost: "Free" })];
  await serve(page, dallas);
  await page.goto("/?view=upcoming");
  await page.locator(".event-poster[data-lead]").click();
  const sheet = page.getByRole("dialog", { name: title });
  await sheet.getByRole("button", { name: "I’m in" }).click();
  await expect(sheet.getByRole("button", { name: "You’re in" })).toBeVisible();
  await sheet.getByRole("button", { name: "Add to calendar" }).click();
  const file = await page.request.get(await sheet.getByRole("link", { name: "Apple Calendar" }).getAttribute("href") ?? "");
  expect(await file.text()).toContain("BEGIN:VEVENT");
  await expect(sheet.getByRole("link", { name: "Google Calendar" })).toHaveAttribute("href", /calendar\.google\.com/);
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("region", { name: "Your plans" })).toContainText(title);
  await expect(page.locator(".event-poster[data-lead]")).not.toContainText(title);

  const other = await browser.newContext({ baseURL: page.url(), serviceWorkers: "block" });
  const joel = await other.newPage();
  await startInApp(joel);
  await joel.addInitScript(() => localStorage.setItem("lifeos.personal-profile.v1", "joel"));
  await serve(joel, []);
  await joel.goto("/?view=upcoming");
  const plan = joel.getByRole("region", { name: "Your plans" }).getByRole("button", { name: new RegExp(title) });
  await expect(plan.getByRole("img", { name: "Josh is in" })).toBeVisible();
  await plan.click();
  await joel.getByRole("button", { name: "I’m in" }).click();
  await expect(page.getByRole("region", { name: "Your plans" }).getByRole("img", { name: "Josh and Joel are in" }).first()).toBeVisible();
  await other.close();
});

test("something not for you goes away and stays away", async ({ page }) => {
  await serve(page);
  await page.goto("/?view=upcoming");
  await page.locator(".event-poster[data-lead]").click();
  await page.getByRole("dialog").getByRole("button", { name: "Not for me" }).click();
  await expect(page.locator(".event-poster[data-lead]")).toContainText("E2E");
  await expect(page.getByText("E2E Movie Trivia Night")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".event-poster[data-lead]")).toBeVisible();
  await expect(page.getByText("E2E Movie Trivia Night")).toHaveCount(0);
  await page.getByRole("button", { name: "Show 1 hidden" }).click();
  await expect(page.getByText("E2E Movie Trivia Night")).not.toHaveCount(0);
});

test("one calendar being down still shows the other, and Try again brings it back", async ({ page }) => {
  let down = true;
  await serve(page);
  await page.route("**/api/events/dallas", (route) => down ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: { events: DALLAS } }));
  await page.goto("/?view=upcoming");
  await expect(page.getByText("Some events couldn’t load.")).toBeVisible();
  await expect(page.locator(".event-poster[data-lead]")).toContainText("E2E Comet Basketball");
  down = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".event-poster[data-lead]")).toContainText("E2E Movie Trivia Night");
  await expect(page.getByText("Some events couldn’t load.")).toHaveCount(0);
});

test("an event someone is in for can't be hidden until they leave it", async ({ page }) => {
  const title = uniqueTitle("E2E Arcade Party");
  await serve(page, [event(title.replaceAll(" ", "-"), title, 8, 19, { cost: "Free" })]);
  await page.goto("/?view=upcoming");
  await page.locator(".event-poster[data-lead]").click();
  const sheet = page.getByRole("dialog", { name: title });
  await expect(sheet.getByRole("button", { name: "Not for me" })).toBeVisible();
  await sheet.getByRole("button", { name: "I’m in" }).click();
  await expect(sheet.getByRole("button", { name: "You’re in" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Not for me" })).toHaveCount(0);
  await sheet.getByRole("button", { name: "Close" }).click();

  await hold(page, page.getByRole("region", { name: "Your plans" }).getByRole("button", { name: new RegExp(title) }));
  await expect(page.getByRole("button", { name: "Share" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Not for me" })).toHaveCount(0);
  await page.getByRole("button", { name: "I’m not going" }).click();
  await expect(page.locator(".event-poster[data-lead]")).toContainText(title);
  await hold(page, page.locator(".event-poster[data-lead]"));
  await expect(page.getByRole("button", { name: "Not for me" })).toBeVisible();
});

for (const moved of [true, false]) test(moved ? "a plan follows its event to a new date" : "a plan whose event left its calendar still ends", async ({ page }) => {
  const title = uniqueTitle("E2E Garden Party");
  const id = title.replaceAll(" ", "-");
  let feed = [event(id, title, 8, 19, { cost: "Free" })];
  await serve(page);
  await page.route("**/api/events/dallas", (route) => route.fulfill({ json: { events: feed } }));
  await page.goto("/?view=upcoming");
  await page.locator(".event-poster[data-lead]").click();
  const sheet = page.getByRole("dialog", { name: title });
  await sheet.getByRole("button", { name: "I’m in" }).click();
  await sheet.getByRole("button", { name: "Close" }).click();
  const plan = page.getByRole("region", { name: "Your plans" }).getByRole("button", { name: new RegExp(title) });
  await expect(plan).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.stringify(localStorage).includes("join-plan"))).toBe(false);

  // The morning after its first date.
  feed = moved ? [event(id, title, 14, 19, { cost: "Free" })] : DALLAS;
  await page.clock.setFixedTime(new Date("2026-12-09T09:00:00-06:00"));
  await page.goto("/?view=upcoming");
  if (moved) await expect(plan).toContainText("Mon · 7 PM");
  else await expect(page.getByRole("heading", { name: "This weekend" })).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(moved ? 1 : 0);
});

test("roommates share time, respond offline and withdraw plans without changing campus RSVPs", async ({ page, browser }) => {
  test.setTimeout(100_000);
  const visit = async (phone: Page) => {
    await phone.route("**/api/integrations/utd/events**", route => route.fulfill({ json: { events: [] } }));
    await phone.route("**/api/events/dallas", route => route.fulfill({ json: { events: [] } }));
    await phone.goto("/?view=upcoming");
    return phone.getByRole("region", { name: "Suite plans" });
  };
  const button = (phone: Page, name: string) => phone.getByRole("button", { name, exact: true });
  const share = async (phone: Page) => {
    await button(phone, "I’m free").click();
    await expect(phone.getByRole("dialog")).toContainText("Anyone with the Pod link");
    await button(phone, "Share availability").press("Enter");
  };
  await page.setViewportSize({ width: 320, height: 690 });
  const host = await visit(page);
  const other = await browser.newContext({ baseURL: page.url(), serviceWorkers: "block" });
  try {
    const phone = await other.newPage();
    await startInApp(phone);
    await phone.addInitScript(() => localStorage.setItem("lifeos.personal-profile.v1", "joel"));
    const guest = await visit(phone);
    await share(page);
    await expect(guest).toContainText("Josh is free until");
    await share(phone);
    await expect(host).toContainText(/(You and Joel|Joel and You) are free until/);
    await button(page, "Make a plan").click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: "Study", exact: true }).press("Enter");
    await button(page, "In 15 min").press("Enter");
    await button(page, "Invite suite").press("Enter");
    await expect(guest).toContainText("Study");
    await other.setOffline(true);
    await guest.getByRole("button", { name: "Maybe" }).click();
    await expect(guest).toContainText("Joel · Maybe");
    await other.setOffline(false);
    await phone.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(host).toContainText("Joel · Maybe", { timeout: 15000 });
    await guest.getByRole("button", { name: "I’m in" }).click();
    await expect(host).toContainText("Joel · In");
    await page.reload();
    await expect(host).toContainText("Joel · In");
    expect(await host.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await button(page, "Cancel plan").click();
    await expect(guest).not.toContainText("Study");
    await button(page, "Stop sharing").click();
    await expect(guest).toContainText("You are free until");
    await button(phone, "Stop sharing").click();
    await expect(host).not.toContainText("free until");
  } finally { await other.close(); }
});
