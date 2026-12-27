import type { Page } from "@playwright/test";
import { DETAILED, expect, savePreferences, test } from "./fixtures";

/**
 * What a careful eye would catch on any phone screen, measured: nothing is wider than the phone, no words are cut
 * or wrap inside a button, nothing is under the profile button, and headings, cards and controls start on one line.
 */
const NOW = new Date("2026-12-22T17:10:00-06:00");
const at = (day: number, hour: number) => new Date(`2026-12-${day}T${hour}:00:00-06:00`).toISOString();
const event = (id: string, title: string, day: number, venue: string, cost: string) =>
  ({ externalId: `layout:${id}`, title, start: at(day, 19), end: at(day, 21), allDay: false, venue, location: venue, miles: 19, cost, url: `https://example.com/${id}`, sourceIds: ["visit-plano"], ingestionSource: "official" });
const EVENTS = [
  event("trivia", "Holiday Movie Trivia Night", 22, "Legacy Hall", "Free"),
  event("comedy", "Stand-up Comedy Showcase with Three Headliners and a Very Long Title", 22, "Mic Drop Comedy Plano at Legacy West", "$25"),
  event("market", "Christmas Market at the Square", 26, "Downtown McKinney", "$10"),
  event("jazz", "Jazz at the Museum", 28, "Dallas Museum of Art", "$15"),
];
const PLACES = [["Dining Hall West", "Dining Hall West"], ["Student Union", "Moe’s Southwest Grill"], ["Library", "Starbucks"]].map(([area, venue]) => ({
  area, venue, id: venue, hours: "Open until 9 PM", open: true, closingSoon: false, boost: true, deliveryRobot: false, sourceIds: ["dining"],
}));
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const DINING = {
  openNow: PLACES, locations: PLACES, unavailable: false, message: null, fetchedAt: NOW.toISOString(), sourceUrl: "https://example.com",
  schedule: DAYS.map((id, index) => ({ id, label: `${id[0].toUpperCase()}${id.slice(1)}, Dec ${21 + index}`, items: PLACES.map(({ area, venue }) => ({ area, venue, windows: ["7:00 AM - 10:30 AM", "11:00 AM - 3:00 PM", "4:30 PM - 9:00 PM"], closed: false })) })),
};
const facility = (id: string, name: string) => ({ id, name, hoursToday: "6 AM – 11 PM", open: true, closesAt: "11 PM" });
const CAMPUS = { recreation: [facility("rec-center-west", "Rec Center West"), facility("activity-center", "Activity Center")], library: facility("library", "McDermott Library"), fetchedAt: NOW.toISOString(), sources: {} };
const DISHES = ["Lemon Pepper Salmon with Roasted Fennel", "Rice", "Rosemary Roasted Potatoes"].map((name, index) => ({ id: String(index), name, calories: "450", ...(index === 1 ? {} : { proteinGrams: 14 }), labels: ["Vegan"] }));

// Measured at rest.
test.use({ contextOptions: { reducedMotion: "reduce" } });

async function stub(page: Page) {
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/events/dallas", (route) => route.fulfill({ json: { events: EVENTS } }));
  await page.route("**/api/integrations/utd/events**", (route) => route.fulfill({ json: { events: [] } }));
  await page.route("**/api/integrations/utd/campus-status**", (route) => route.fulfill({ json: CAMPUS }));
  await page.route("**/api/integrations/utd/dining", (route) => route.fulfill({ json: DINING }));
  await page.route("**/api/integrations/utd/dining/menu**", (route) => route.fulfill({ json: {
    periods: ["Breakfast", "Lunch", "Dinner"].map((name) => ({ id: name, name, categories: ["Grill", "Global Kitchen"].map((category) => ({ id: category, name: category, items: DISHES })) })),
    unavailable: false, date: new URL(route.request().url()).searchParams.get("date"), fetchedAt: NOW.toISOString(), source: "Dine On Campus", sourceUrl: "https://example.com",
  } }));
}

/** One line per thing that is off, on whatever is on screen. */
const problems = (page: Page) => page.evaluate(() => {
  const out = new Set<string>();
  const shown = (node: Element) => node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && node.getClientRects().length > 0;
  const name = (node: Element) => `${node.tagName.toLowerCase()}.${node.getAttribute("class")?.split(" ")[0] ?? ""} “${node.textContent?.trim().slice(0, 36)}”`;
  const words = (node: Element) => { const range = document.createRange(); range.selectNodeContents(node); return range.getBoundingClientRect(); };
  const sheet = [...document.querySelectorAll("dialog[open], [aria-modal='true'], .gym-surface_shell")].filter(shown).at(-1);
  const root = sheet ?? document.querySelector(".app-main")!;
  const scroller = sheet ?? [...document.querySelectorAll(".utd-hub_content, .workspace")].filter(shown).at(-1)!;
  const sideways = (node: Element) => { for (let up = node.parentElement; up && up !== root; up = up.parentElement) if (/auto|scroll/.test(getComputedStyle(up).overflowX) && up.scrollWidth > up.clientWidth + 1 && !up.matches(".utd-hub_content, .workspace")) return true; return false; };

  for (const node of [root, scroller, ...root.querySelectorAll(".gym-surface_mainScroll, .utd-hub_content")]) if (shown(node) && node.scrollWidth > node.clientWidth + 1) out.add(`wider than the phone: ${name(node)} ${node.scrollWidth} > ${node.clientWidth}`);

  for (const node of root.querySelectorAll<HTMLElement>("*")) {
    if (![...node.childNodes].some((child) => child.nodeType === 3 && child.textContent!.trim()) || !shown(node) || node.closest("svg, option, .lifeos-visually-hidden, [aria-hidden='true']")) continue;
    const box = words(node);
    if (box.width < 2) continue;
    if (!sideways(node) && (box.left < -1 || box.right > innerWidth + 1)) out.add(`past the edge: ${name(node)}`);
    const button = node.closest("button, a, summary");
    if (button && (box.left < button.getBoundingClientRect().left - 1 || box.right > button.getBoundingClientRect().right + 1)) out.add(`outside its button: ${name(button)}`);
    // Short button labels stay on one line.
    if (node.closest(".lifeos-action, .lifeos-segmented > button, .lifeos-filters > button, .focus-more > button, .focus-log, .lifeos-stepper > button, .todo-mobile-menu > button")
      && box.height > parseFloat(getComputedStyle(node).fontSize) * 2) out.add(`wraps in its button: ${name(node)}`);
  }
  for (const title of root.querySelectorAll<HTMLElement>("h1, h2")) if (shown(title) && title.scrollHeight > title.clientHeight + 8 && getComputedStyle(title).overflowY !== "visible") out.add(`cut short: ${name(title)}`);

  if (!sheet) {
    const corner = document.querySelector(".profile-corner > button");
    const face = corner && shown(corner) ? corner.querySelector("span")!.getBoundingClientRect() : null;
    if (face) for (const node of root.querySelectorAll("button, a, summary, input, h1, p")) {
      if (!shown(node) || corner!.contains(node)) continue;
      const box = node.matches("h1, p") ? words(node) : node.getBoundingClientRect();
      if (box.left < face.right && box.right > face.left && box.top < face.bottom && box.bottom > face.top) out.add(`under the profile button: ${name(node)}`);
    }
    // Titles, section headings, cards and full-width controls start on one line.
    const edge = 16;
    for (const node of root.querySelectorAll("h1, h2, .simple-list, .simple-card, .event-list, .event-poster[data-lead], .suite-instances, .settings-groups, .lifeos-segmented, .simple-add")) {
      if (!shown(node) || sideways(node) || node.parentElement?.closest(".simple-list, .simple-card, .lifeos-panel, .settings-group, .home-card, .event-poster, .dhw-meals, .hours-area-group, .gym-surface_sectionTitle, .activity-quest")) continue;
      if (Math.abs(node.getBoundingClientRect().left - edge) > 1) out.add(`off the left edge by ${Math.round(node.getBoundingClientRect().left - edge)}: ${name(node)}`);
    }
  }
  return [...out];
});

const SIZES = [[320, 568, ""], [375, 667, ""], [402, 874, ""], [430, 932, ""], [402, 874, "large"], [320, 568, "large"]] as const;

for (const [width, height, textSize] of SIZES) {
  test(`every screen is in line at ${width}px${textSize && ` with ${textSize} text`}`, async ({ page }) => {
    test.setTimeout(180_000);
    await stub(page);
    await page.setViewportSize({ width, height });
    await savePreferences(page, textSize ? { textSize } : {});
    const found: string[] = [];
    const look = async (screen: string) => { await page.waitForTimeout(250); found.push(...(await problems(page)).map((problem) => `${screen}: ${problem}`)); };
    const titles: Record<string, number> = {};

    for (const [view, ready] of [["upcoming", "Holiday Movie Trivia Night"], ["utd#gym", "Up next"], ["roommates", "Add a chore"], ["utd#dining", "Global Kitchen"], ["utd#hours", "Starbucks"], ["todo", "Personal"], ["settings", "Advanced"], ["tide", "XP"]]) {
      await page.goto(`/?view=${view}`);
      await expect(page.getByText(ready).filter({ visible: true }).first()).toBeVisible();
      if (view !== "tide") await look(view); // Its controls float on the water, with rules of their own.
      titles[view] = await page.getByRole("heading", { level: 1 }).filter({ visible: true }).first().evaluate((title) => {
        const range = document.createRange();
        range.selectNodeContents(title);
        return Math.round(range.getBoundingClientRect().top);
      });
    }
    // Going from tab to tab, only the word changes.
    expect(new Set(["upcoming", "utd#gym", "roommates", "utd#dining", "tide"].map((view) => titles[view])).size, JSON.stringify(titles)).toBe(1);
    expect(new Set(["utd#hours", "todo", "settings"].map((view) => titles[view])).size, JSON.stringify(titles)).toBe(1);

    await page.goto("/?view=roommates");
    await page.getByRole("button", { name: "Add a chore" }).click();
    await look("chore form");
    await page.goto("/?view=utd#gym");
    await page.getByRole("button", { name: /^Lower A/ }).first().click();
    await page.getByRole("button", { name: "Start Lower A" }).click();
    await page.getByRole("button", { name: "Focus mode" }).click();
    await page.getByRole("button", { name: "Next exercise" }).click();
    await expect(page.getByRole("heading", { name: "Dumbbell Romanian Deadlift" })).toBeVisible();
    await look("workout");
    await page.getByRole("button", { name: "More", exact: true }).click();
    await look("exercise options");
    expect(found).toEqual([]);
  });
}

test("the detailed layouts, and To Do and Settings as tabs, are in line too", async ({ page }) => {
  await stub(page);
  await page.setViewportSize({ width: 375, height: 667 });
  await savePreferences(page, { ...DETAILED, tabs: ["todo", "gym", "chores", "settings"] });
  const found: string[] = [];
  for (const [view, ready] of [["todo", "Personal"], ["utd#gym", "Up next"], ["roommates", "Added chores"], ["settings", "Advanced"]]) {
    await page.goto(`/?view=${view}`);
    await expect(page.getByText(ready).filter({ visible: true }).first()).toBeVisible();
    await page.waitForTimeout(250);
    found.push(...(await problems(page)).map((problem) => `${view}: ${problem}`));
  }
  expect(found).toEqual([]);
});
