import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// A Tuesday, so every fixture event falls inside the visible week.
const NOW = new Date("2026-12-08T09:00:00-06:00");

function event(id: string, title: string, day: number, hour: number, priority: "high_value" | "optional") {
  const start = new Date(`2026-12-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00-06:00`);
  return {
    externalId: `e2e-${id}`,
    title,
    start: start.toISOString(),
    end: new Date(start.getTime() + 60 * 60_000).toISOString(),
    allDay: false,
    location: "ECSW 1.315",
    url: `https://calendar.utdallas.edu/event/e2e-${id}`,
    sourceIds: ["e2e"],
    priority,
    priorityReason: priority === "high_value" ? "Matches your engineering interests" : undefined,
    ingestionSource: "official" as const,
  };
}

const FEED = {
  events: [
    event("career", "E2E Career Fair Prep", 8, 13, "high_value"),
    event("robotics", "E2E Robotics Club Demo", 9, 15, "high_value"),
    event("research", "E2E Undergraduate Research Talk", 9, 17, "high_value"),
    event("hackathon", "E2E Hackathon Kickoff", 10, 18, "high_value"),
    event("honors", "E2E Honors Mixer", 11, 16, "high_value"),
    event("games", "E2E Board Game Night", 11, 19, "optional"),
    // Clubs publish some weekly meetings as one term-long span.
    {
      ...event("term", "E2E Weekly Club Meetup", 8, 16, "high_value"),
      start: new Date("2026-08-27T16:00:00-05:00").toISOString(),
      end: new Date("2026-12-10T17:00:00-06:00").toISOString(),
    },
  ],
};

async function serveFeed(page: Page) {
  await page.route("**/api/integrations/utd/events**", (route) => route.fulfill({ json: FEED }));
  await page.route("**/api/upcoming/events**", (route) => route.fulfill({ json: { events: [] } }));
}

test.describe("Upcoming on iPhone", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(NOW);
  });

  test("For You shows three recommendations, and search filters the week", async ({ page }) => {
    await serveFeed(page);
    await page.goto("/?view=upcoming");

    const cards = page.locator(".upcoming-calendar-view_recommendationGrid > button").filter({ visible: true });
    await expect(cards).toHaveCount(3);
    const showMore = page.getByRole("button", { name: "Show 2 more recommendations" });
    await expect(showMore).toBeVisible();
    await showMore.click();
    await expect(cards).toHaveCount(5);

    await page.getByRole("searchbox", { name: "Search upcoming events" }).fill("robotics");
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText("E2E Robotics Club Demo");
    await expect(page.getByText("E2E Career Fair Prep").filter({ visible: true })).toHaveCount(0);

    // A term-long span is listed as ongoing, never recommended or conflict-checked.
    const ongoing = page.getByRole("region", { name: "Ongoing events" });
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect(ongoing).toContainText("E2E Weekly Club Meetup");
    await expect(ongoing).toContainText("Through Dec 10");
    await expect(cards.filter({ hasText: "E2E Weekly Club Meetup" })).toHaveCount(0);
    await ongoing.getByRole("button", { name: /E2E Weekly Club Meetup/ }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toContainText("Ongoing event");
    await expect(sheet.getByRole("button", { name: /Add to My Calendar|Add anyway/ })).toHaveCount(0);
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(page.getByText("E2E Career Fair Prep").filter({ visible: true })).not.toHaveCount(0);
  });

  test("Week makes room for a day with several all-day events above the hours", async ({ page }) => {
    const allDay = ["Career Fair", "Closing Date", "Art Exhibit", "Food Drive"].map((title, index) => ({
      ...event(`all-day-${index}`, `E2E ${title}`, 8, 0, "optional"), allDay: true, end: new Date("2026-12-09T00:00:00-06:00").toISOString(),
    }));
    await page.route("**/api/integrations/utd/events**", (route) => route.fulfill({ json: { events: [...FEED.events, ...allDay] } }));
    await page.route("**/api/upcoming/events**", (route) => route.fulfill({ json: { events: [] } }));
    await page.goto("/?view=upcoming");
    await page.getByRole("navigation", { name: "Upcoming views" }).getByRole("button", { name: "Week" }).click();
    const more = page.getByRole("button", { name: /more all-day events on December 8/ });
    await expect(more).toBeVisible();
    const bottom = await more.evaluate((element) => element.getBoundingClientRect().bottom);
    expect(await page.locator(".upcoming-calendar-view_timeRail").evaluate((element) => element.getBoundingClientRect().top)).toBeGreaterThanOrEqual(bottom);
  });

  test("student picks combine with search and clear with the other filters", async ({ page }) => {
    await serveFeed(page);
    await page.route("**/api/integrations/utd/events**", route => route.fulfill({ json: { events: [
      event("admin", "Staff only workshop", 9, 12, "high_value"),
      event("food", "Pizza party", 9, 14, "optional"),
    ] } }));
    await page.goto("/?view=upcoming");
    const toggle = page.getByRole("button", { name: "Student picks" });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Staff only workshop")).toHaveCount(0);
    await expect(page.getByText("Food & giveaways")).toBeVisible();
    await page.getByRole("searchbox").fill("staff");
    await page.getByRole("button", { name: "Reset filters" }).click();
    await expect(page.getByText("Staff only workshop")).toBeVisible();
  });

  test("a failed full feed offers Retry events and keeps the events already shown", async ({ page }) => {
    let fullStatus = 503;
    // The one-page preview loads; the complete feed fails until retried.
    await page.route("**/api/integrations/utd/events**", (route) => {
      const preview = new URL(route.request().url()).searchParams.get("pages") === "1";
      return preview || fullStatus === 200
        ? route.fulfill({ json: FEED })
        : route.fulfill({ status: fullStatus, json: { error: "stubbed failure" } });
    });
    await page.route("**/api/upcoming/events**", (route) => route.fulfill({ json: { events: [] } }));
    await page.goto("/?view=upcoming");

    // Recommendation order follows schedule fit, so check the week's total instead of one card.
    const weekCount = page.getByText("6 events", { exact: true });
    const retry = page.getByRole("button", { name: "Retry events" });
    await expect(retry).toBeVisible();
    await expect(weekCount).toBeVisible();

    fullStatus = 200;
    await retry.click();
    await expect(retry).toHaveCount(0);
    await expect(weekCount).toBeVisible();
  });
});
