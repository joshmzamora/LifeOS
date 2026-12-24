/** @vitest-environment jsdom */
import { Activity, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DhwMenuPanel } from "./utd-dining-panel";
import { fetchClientViewSnapshot } from "@/lib/integrations/utd/client-view-cache";

type Menu = {
  date: string;
  unavailable: boolean;
  sourceUrl: string;
  periods: Array<{
    id: string;
    name: string;
    categories: Array<{ id: string; name: string; items: Array<{ id: string; name: string; labels: string[] }> }>;
  }>;
};

const snapshots = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@/lib/integrations/utd/client-view-cache", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/integrations/utd/client-view-cache")>(),
  DHW_LOCATION_ID: "dhw",
  DINING_MENU_STALE_MAX_AGE_MS: 86_400_000,
  diningMenuCache: (_location: string, date: string) => ({ key: date, url: `/menu/${date}`, maxAgeMs: 1_800_000 }),
  readClientViewSnapshot: (key: string) => snapshots.get(key) ?? null,
  fetchClientViewSnapshot: vi.fn(),
}));

function menuFor(date: string, breakfast = "Breakfast eggs", lunch = "Lunch pasta"): Menu {
  return {
    date,
    unavailable: false,
    sourceUrl: "https://dineoncampus.com/",
    periods: [
      { id: "breakfast", name: "Breakfast", categories: [
        { id: "condiments", name: "Condiments", items: [{ id: "sauce", name: "Hot sauce", labels: [] }] },
        { id: "grill", name: "Grill", items: [{ id: "eggs", name: breakfast, labels: ["Vegetarian"] }] },
        { id: "bakery", name: "Bakery", items: [{ id: "toast", name: "Toast", labels: ["Vegan"] }] },
      ] },
      { id: "lunch", name: "Lunch", categories: [
        { id: "salad", name: "Salad", items: [{ id: "pasta", name: lunch, labels: ["Vegetarian"] }] },
        { id: "pizza", name: "Pizza", items: [{ id: "slice", name: "Cheese slice", labels: [] }] },
      ] },
    ],
  };
}

const fetchMock = vi.mocked(fetchClientViewSnapshot);
let host: HTMLDivElement;
let root: Root;

async function mount() {
  await act(async () => { root.render(<DhwMenuPanel loadingLocations={false} />); });
}

async function click(button: HTMLButtonElement | null) {
  expect(button).not.toBeNull();
  await act(async () => { button?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
}

function buttonNamed(name: string): HTMLButtonElement | null {
  return [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === name) ?? null;
}

const station = (name: string) => [...host.querySelectorAll<HTMLButtonElement>(".dhw-category-heading")].find((button) => button.querySelector("h3")?.textContent === name) ?? null;
const isOpen = (name: string) => station(name)?.getAttribute("aria-expanded") === "true";

beforeEach(() => {
  snapshots.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-14T14:00:00Z"));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (key) => snapshots.get(key) as never);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("shows every station with its first dishes, one tap from the rest, and accessible meal switches", async () => {
  snapshots.set("2026-11-14", menuFor("2026-11-14"));
  await mount();

  expect(host.textContent).toContain("Breakfast eggs");
  expect(host.textContent).toContain("Toast");
  expect(isOpen("Grill")).toBe(false);
  // Sauces wait behind one row under the food.
  expect(station("Condiments")).toBeNull();
  expect(host.querySelector<HTMLButtonElement>('.dhw-period-tabs button[aria-pressed="true"]')?.textContent).toContain("Breakfast");

  await click(buttonNamed("Lunch"));
  expect(host.textContent).toContain("Lunch pasta");
  expect(isOpen("Pizza")).toBe(false);
  await click(station("Pizza"));
  expect(isOpen("Pizza")).toBe(true);
  await click(buttonNamed("Breakfast"));
  await click(buttonNamed("Condiments"));
  expect(station("Condiments")).not.toBeNull();
});

it("switches cached dates immediately and returns to today in one tap", async () => {
  snapshots.set("2026-11-14", menuFor("2026-11-14"));
  snapshots.set("2026-11-15", menuFor("2026-11-15", "Sunday waffles"));
  await mount();

  await click(host.querySelector<HTMLButtonElement>('button[aria-label="Next day"]'));
  expect(host.textContent).toContain("Sunday waffles");
  expect(host.textContent).not.toContain("Breakfast eggs");
  await click(host.querySelector<HTMLButtonElement>('button[aria-label="Back to today"]'));
  expect(host.textContent).toContain("Breakfast eggs");
  expect(host.textContent).not.toContain("Sunday waffles");
});

it("advances an unattended installed view to the new Dallas day", async () => {
  vi.setSystemTime(new Date("2026-11-15T05:59:00Z"));
  snapshots.set("2026-11-14", menuFor("2026-11-14"));
  snapshots.set("2026-11-15", menuFor("2026-11-15", "Sunday waffles"));
  await mount();
  expect(host.textContent).toContain("Lunch pasta");

  vi.setSystemTime(new Date("2026-11-15T06:01:00Z"));
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(host.textContent).toContain("Sunday waffles");
  expect(host.textContent).not.toContain("Lunch pasta");
});

it("offers a retry after an initial failure without requiring a page reload", async () => {
  fetchMock.mockRejectedValueOnce(new Error("Dining service offline"))
    .mockResolvedValueOnce(menuFor("2026-11-14") as never);
  await mount();
  expect(host.textContent).toContain("The menu couldn’t load");
  expect(host.textContent).not.toContain("Dining service offline");
  await click(buttonNamed("Try again"));
  expect(host.textContent).toContain("Breakfast eggs");
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("keeps saved dishes on provider outage and during a manual retry", async () => {
  snapshots.set("2026-11-14", menuFor("2026-11-14"));
  const unavailable = { date: "2026-11-14", unavailable: true, sourceUrl: "", periods: [], message: "Source offline" };
  fetchMock.mockImplementationOnce(async (key) => { snapshots.set(key, unavailable); return unavailable as never; });
  await mount();
  expect(host.textContent).toContain("Breakfast eggs");
  expect(host.textContent).toContain("Showing saved dishes");

  let finishRetry!: (value: Menu) => void;
  fetchMock.mockImplementationOnce(() => new Promise<Menu>((resolve) => { finishRetry = resolve; }) as never);
  await click(host.querySelector<HTMLButtonElement>(".utd-campus-alert button"));
  expect(host.textContent).toContain("Breakfast eggs");
  expect(host.textContent).not.toContain("The menu couldn’t load");
  await act(async () => { finishRetry(menuFor("2026-11-14", "Updated eggs")); });
  expect(host.textContent).toContain("Updated eggs");
  expect(host.textContent).not.toContain("Showing saved dishes");
});

it("never paints cached dishes whose embedded day disagrees with their date key", async () => {
  // An older client could have persisted this payload before date validation.
  snapshots.set("2026-11-14", menuFor("2026-11-13", "Yesterday's eggs"));
  let finishLoad!: (value: Menu) => void;
  fetchMock.mockImplementationOnce(() => new Promise<Menu>((resolve) => { finishLoad = resolve; }) as never);

  await mount();
  expect(host.textContent).not.toContain("Yesterday's eggs");
  expect(host.querySelector(".utd-campus-loading")).not.toBeNull();

  await act(async () => { finishLoad(menuFor("2026-11-14")); });
  expect(host.textContent).toContain("Breakfast eggs");
});

it("rejects malformed persisted menu periods before rendering the station list", async () => {
  snapshots.set("2026-11-14", {
    date: "2026-11-14", unavailable: false, periods: [{ id: "breakfast", name: "Breakfast", categories: null }],
  });
  let finishLoad!: (value: Menu) => void;
  fetchMock.mockImplementationOnce(() => new Promise<Menu>((resolve) => { finishLoad = resolve; }) as never);

  await mount();
  expect(host.querySelector(".utd-campus-loading")).not.toBeNull();
  await act(async () => { finishLoad(menuFor("2026-11-14")); });
  expect(host.textContent).toContain("Breakfast eggs");
});

it("shows a retryable error instead of crashing on an invalid provider response", async () => {
  fetchMock.mockResolvedValueOnce({
    date: "2026-11-14", unavailable: false, periods: [{ id: "breakfast", name: "Breakfast", categories: null }],
  } as never);
  await mount();
  expect(host.textContent).toContain("The menu couldn’t load");
  expect(buttonNamed("Try again")).not.toBeNull();
});

it("keeps saved dishes and hides technical fetch errors after refresh failures", async () => {
  snapshots.set("2026-11-14", menuFor("2026-11-14"));
  fetchMock.mockRejectedValueOnce(new Error("HTTP 503 internal backend exception"));
  await mount();
  expect(host.textContent).toContain("Breakfast eggs");
  expect(host.textContent).toContain("Showing saved dishes");
  expect(host.textContent).not.toContain("HTTP 503 internal backend exception");
});

it("starts with closed stations when the preferred meal changes at 10:30 in Dallas", async () => {
  vi.setSystemTime(new Date("2026-11-14T16:29:00Z"));
  snapshots.set("2026-11-14", menuFor("2026-11-14"));
  await mount();
  expect(host.textContent).toContain("Breakfast eggs");

  await act(async () => { vi.advanceTimersByTime(120_000); });
  expect(host.textContent).toContain("Lunch pasta");
  expect(isOpen("Pizza")).toBe(false);
});

it("retains the chosen meal and expanded stations when a background update completes", async () => {
  snapshots.set("2026-11-14", menuFor("2026-11-14"));
  let finishRefresh!: (value: Menu) => void;
  fetchMock.mockImplementationOnce(() => new Promise<Menu>((resolve) => { finishRefresh = resolve; }) as never);
  await mount();
  await click(buttonNamed("Lunch"));
  await click(station("Pizza"));
  expect(isOpen("Pizza")).toBe(true);

  await act(async () => { finishRefresh(menuFor("2026-11-14", "Breakfast eggs", "Fresh lunch pasta")); });
  expect(host.textContent).toContain("Fresh lunch pasta");
  expect(isOpen("Pizza")).toBe(true);
  expect(host.querySelector<HTMLButtonElement>('.dhw-period-tabs button[aria-pressed="true"]')?.textContent).toContain("Lunch");
});

it("does not paint a late result from the previously selected day", async () => {
  snapshots.set("2026-11-14", menuFor("2026-11-14"));
  snapshots.set("2026-11-15", menuFor("2026-11-15", "Sunday waffles"));
  let finishOldDay!: (value: Menu) => void;
  fetchMock.mockImplementationOnce(() => new Promise<Menu>((resolve) => { finishOldDay = resolve; }) as never)
    .mockResolvedValueOnce(menuFor("2026-11-15", "Sunday waffles") as never);
  await mount();
  await click(host.querySelector<HTMLButtonElement>('button[aria-label="Next day"]'));
  expect(host.textContent).toContain("Sunday waffles");

  await act(async () => { finishOldDay(menuFor("2026-11-14", "Late breakfast")); });
  expect(host.textContent).toContain("Sunday waffles");
  expect(host.textContent).not.toContain("Late breakfast");
});

it("updates the Dallas date when React Activity reveals Dining without a focus event", async () => {
  vi.setSystemTime(new Date("2026-11-15T05:59:00Z"));
  snapshots.set("2026-11-14", menuFor("2026-11-14"));
  snapshots.set("2026-11-15", menuFor("2026-11-15", "Sunday waffles"));
  await act(async () => { root.render(<Activity mode="visible"><DhwMenuPanel loadingLocations={false} /></Activity>); });
  expect(host.textContent).toContain("Lunch pasta");

  await act(async () => { root.render(<Activity mode="hidden"><DhwMenuPanel loadingLocations={false} /></Activity>); });
  vi.setSystemTime(new Date("2026-11-15T06:01:00Z"));
  await act(async () => { root.render(<Activity mode="visible"><DhwMenuPanel loadingLocations={false} /></Activity>); });

  expect(host.textContent).toContain("Sunday waffles");
  expect(host.textContent).not.toContain("Lunch pasta");
  expect(host.querySelector(".lifeos-page-header p")?.textContent).toContain("Nov 15");
});

it("reselects the current meal when a hidden React Activity view resumes", async () => {
  vi.setSystemTime(new Date("2026-11-14T16:29:00Z"));
  snapshots.set("2026-11-14", menuFor("2026-11-14"));
  await act(async () => { root.render(<Activity mode="visible"><DhwMenuPanel loadingLocations={false} /></Activity>); });
  expect(host.textContent).toContain("Breakfast eggs");
  await act(async () => { root.render(<Activity mode="hidden"><DhwMenuPanel loadingLocations={false} /></Activity>); });
  vi.setSystemTime(new Date("2026-11-14T16:31:00Z"));
  await act(async () => { root.render(<Activity mode="visible"><DhwMenuPanel loadingLocations={false} /></Activity>); });
  expect(host.textContent).toContain("Lunch pasta");
  expect(isOpen("Pizza")).toBe(false);
});

it.each([
  ["spring DST", "2026-03-08T05:59:00Z", "2026-03-08T06:01:00Z", "2026-03-07", "2026-03-08"],
  ["fall DST", "2026-11-01T04:59:00Z", "2026-11-01T05:01:00Z", "2026-10-31", "2026-11-01"],
])("advances the day at Dallas midnight during %s", async (_name, before, after, oldDay, newDay) => {
  vi.setSystemTime(new Date(before));
  snapshots.set(oldDay, menuFor(oldDay, "Breakfast eggs", "Yesterday's dinner"));
  snapshots.set(newDay, menuFor(newDay, "Today's breakfast"));
  await mount();
  expect(host.textContent).toContain("Yesterday's dinner");

  vi.setSystemTime(new Date(after));
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(host.textContent).toContain("Today's breakfast");
  expect(host.textContent).not.toContain("Yesterday's dinner");
});

it("shows loading, a real empty response, then recovers through Try again", async () => {
  let finishLoad!: (value: Menu) => void;
  fetchMock.mockImplementationOnce(() => new Promise<Menu>((resolve) => { finishLoad = resolve; }) as never)
    .mockResolvedValueOnce(menuFor("2026-11-14") as never);

  await mount();
  expect(host.querySelector(".utd-campus-loading")).not.toBeNull();
  expect(host.querySelector('[role="status"][aria-label="Loading Dining Hall West menu for Today"]')).not.toBeNull();
  expect(host.textContent).not.toContain("Breakfast eggs");
  await act(async () => { finishLoad({ ...menuFor("2026-11-14"), periods: [] }); });
  expect(host.textContent).toContain("No menu yet");
  expect(host.textContent).not.toContain("The menu couldn’t load");

  await click(buttonNamed("Try again"));
  expect(host.textContent).toContain("Breakfast eggs");
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("moves a browsed day that has since passed to today", async () => {
  vi.setSystemTime(new Date("2026-11-14T02:00:00Z")); // Friday evening in Dallas
  snapshots.set("2026-11-13", menuFor("2026-11-13"));
  snapshots.set("2026-11-14", menuFor("2026-11-14", "Saturday eggs", "Saturday pasta"));
  snapshots.set("2026-11-15", menuFor("2026-11-15", "Sunday waffles"));
  await mount();
  await click(host.querySelector<HTMLButtonElement>('button[aria-label="Next day"]'));
  expect(host.textContent).toContain("Saturday eggs");

  vi.setSystemTime(new Date("2026-11-15T15:00:00Z")); // Not opened again until Sunday
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(host.textContent).toContain("Sunday waffles");
  expect(host.textContent).not.toContain("Saturday eggs");
});

it.each(["saved", "first"])("keeps the chosen meal and opened stations when returning to a %s menu during the same meal", async (kind) => {
  if (kind === "saved") snapshots.set("2026-11-14", menuFor("2026-11-14"));
  else fetchMock.mockImplementationOnce(async (key) => { snapshots.set(key, menuFor("2026-11-14")); return menuFor("2026-11-14") as never; });
  const show = (mode: "visible" | "hidden") => act(async () => { root.render(<Activity mode={mode}><DhwMenuPanel loadingLocations={false} /></Activity>); });
  await show("visible");
  await click(buttonNamed("Lunch"));
  await click(station("Pizza"));
  expect(isOpen("Pizza")).toBe(true);

  await show("hidden");
  await show("visible");
  expect(host.querySelector('.dhw-period-tabs button[aria-pressed="true"]')?.textContent).toContain("Lunch");
  expect(isOpen("Pizza")).toBe(true);

  // Once the next meal starts, a return selects what is being served.
  await click(buttonNamed("Breakfast"));
  await show("hidden");
  vi.setSystemTime(new Date("2026-11-14T16:31:00Z"));
  await show("visible");
  expect(host.querySelector('.dhw-period-tabs button[aria-pressed="true"]')?.textContent).toContain("Lunch");
});

it("keeps the full saved menu when a refresh is missing a meal", async () => {
  snapshots.set("2026-11-14", menuFor("2026-11-14"));
  const partial = { ...menuFor("2026-11-14"), periods: menuFor("2026-11-14").periods.slice(0, 1), incomplete: true };
  fetchMock.mockResolvedValueOnce(partial as never);
  await mount();
  expect(buttonNamed("Lunch")).not.toBeNull();
  expect(host.textContent).toContain("Showing saved dishes");
});

it("shows the meals it has and offers a retry when the first load is missing a meal", async () => {
  const partial = { ...menuFor("2026-11-14"), periods: menuFor("2026-11-14").periods.slice(0, 1), incomplete: true };
  fetchMock.mockResolvedValueOnce(partial as never).mockResolvedValueOnce(menuFor("2026-11-14") as never);
  await mount();
  expect(host.textContent).toContain("Breakfast eggs");
  expect(host.textContent).toContain("Some meals could not be loaded.");
  await click(buttonNamed("Try again"));
  expect(buttonNamed("Lunch")).not.toBeNull();
  expect(host.textContent).not.toContain("Some meals could not be loaded.");
});

it("says the hall is closed once, and what is open instead", async () => {
  const place = (venue: string, hours: string, open: boolean) => ({ area: "Andromeda Hall (RHA)", venue, hours, open, closingSoon: false, boost: false, deliveryRobot: false, sourceIds: [] });
  fetchMock.mockResolvedValue({ date: "2026-11-14", unavailable: true, sourceUrl: "", periods: [] } as never);
  await act(async () => { root.render(<DhwMenuPanel location={place("Dining Hall West", "Closed.", false)} places={[place("Dining Hall West", "Closed.", false), place("Comet Pi", "11:00 a.m. – 9:00 p.m.", false)]} loadingLocations={false} />); });
  expect(host.textContent!.match(/closed/gi)).toHaveLength(1);
  expect(host.querySelector(".dhw-elsewhere")!.textContent).toBe("Open todayComet PiAndromeda Hall11 AM–9 PM");
  expect(buttonNamed("Try again")).toBeNull();
  // Another day isn't about right now.
  await click(host.querySelector<HTMLButtonElement>('button[aria-label="Next day"]'));
  expect(host.querySelector(".dhw-status")!.textContent).toContain("Nov 15");
});

it("puts the meal ahead of extras and keeps device hearts out of other profiles", async () => {
  const day = menuFor("2026-11-14");
  day.periods[0].categories[1].items.unshift({ id: "roll", name: "Dinner roll", labels: [] });
  snapshots.set(day.date, day);
  const key = "lifeos.personal-profile.v1";
  const before = localStorage.getItem(key);
  localStorage.setItem(key, "joel");
  try {
    await mount();
    expect(station("Grill")?.textContent).toContain("Breakfast eggs, Dinner roll");
    await click(station("Grill"));
    await click(host.querySelector<HTMLButtonElement>('[aria-label="Favorite Dinner roll"]'));
    expect(host.querySelector('[aria-label="Show Dinner roll at Grill for Breakfast"]')).not.toBeNull();
    await act(async () => {
      localStorage.setItem(key, "arav");
      window.dispatchEvent(new Event("storage"));
    });
    expect(host.querySelector(".dhw-favorites")).toBeNull();
    expect(host.querySelector('[aria-label="Favorite Dinner roll"]')?.getAttribute("aria-pressed")).toBe("false");
  } finally {
    localStorage.removeItem("pod.dining.favorites.v1.joel");
    if (before === null) localStorage.removeItem(key);
    else localStorage.setItem(key, before);
  }
});

it("limits favorite shortcuts to dietary matches and never carries them into another date", async () => {
  snapshots.set("2026-11-14", menuFor("2026-11-14"));
  const tomorrow = menuFor("2026-11-15", "Oats", "Rice");
  tomorrow.periods[0].categories = tomorrow.periods[0].categories.filter(category => category.id !== "bakery");
  snapshots.set(tomorrow.date, tomorrow);
  const key = "lifeos.personal-profile.v1";
  const before = localStorage.getItem(key);
  localStorage.setItem(key, "joel");
  localStorage.setItem("pod.dining.favorites.v1.joel", JSON.stringify(["breakfast eggs", "toast", "lunch pasta"]));
  try {
    await mount();
    const favorites = () => host.querySelectorAll(".dhw-favorites button");
    expect(favorites()).toHaveLength(3);
    await click(buttonNamed("Vegan"));
    expect(favorites()).toHaveLength(1);
    expect(favorites()[0].textContent).toContain("Toast");
    await click(favorites()[0] as HTMLButtonElement);
    expect(buttonNamed("Vegan")?.getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Favorite Toast");
    await click(buttonNamed("All"));
    expect(favorites()).toHaveLength(3);
    await click(host.querySelector<HTMLButtonElement>('[aria-label="Next day"]'));
    expect(favorites()).toHaveLength(0);
  } finally {
    localStorage.removeItem("pod.dining.favorites.v1.joel");
    if (before === null) localStorage.removeItem(key);
    else localStorage.setItem(key, before);
  }
});

it("never turns an allergen or a negated tag into a diet badge, even from an already saved menu", async () => {
  const day = menuFor("2026-11-14");
  day.periods[0].categories = [{ id: "grill", name: "Grill", items: [
    { id: "bun", name: "Bun", labels: ["Gluten", "Wheat"] },
    { id: "burger", name: "Burger", labels: ["Non-Vegan", "Contains Gluten"] },
    { id: "cheese", name: "Cheese", labels: ["Not Vegan", "Vegetarian"] },
    { id: "rice", name: "Rice", labels: ["Avoiding Gluten", "Vegan", "Vegetarian"] },
  ] }];
  snapshots.set(day.date, day);
  await mount();
  await click(station("Grill"));
  const marks = (dish: string) => [...host.querySelectorAll(`[data-dish="${dish}"] em`)].map((mark) => mark.getAttribute("title"));
  expect(marks("bun")).toEqual([]);
  expect(marks("burger")).toEqual([]);
  expect(marks("cheese")).toEqual(["Vegetarian"]);
  expect(marks("rice")).toEqual(["Vegan", "Gluten-friendly"]);
  // The filter agrees with the badges.
  await click(buttonNamed("Gluten-friendly"));
  expect([...host.querySelectorAll<HTMLElement>("[data-dish]")].map((row) => row.dataset.dish)).toEqual(["rice"]);
});

const place = (venue: string, hours: string, open: boolean) =>
  ({ area: "Student Union (SU)", venue, hours, open, closingSoon: false, boost: false, deliveryRobot: false, sourceIds: [] });
const statusLine = () => host.querySelector(".dhw-status")!;

it("lists only places that open today when the hall is closed", async () => {
  fetchMock.mockResolvedValue({ date: "2026-11-14", unavailable: false, sourceUrl: "", periods: [] } as never);
  const places = [
    place("Chick-Fil-A", "Closed. Opens Jan 19 at 8:00am.", false), place("Crave", "Closed. Opens tomorrow at 11:00am.", false),
    place("Tea Co", "Closed", false), place("Comet Pi", "11:00 a.m. – 9:00 p.m.", false),
    place("Panda", "Closed. Opens at 10:30am.", false), place("Starbucks", "Open. Closes at 9:00pm.", true),
  ];
  await act(async () => { root.render(<DhwMenuPanel location={place("Dining Hall West", "Closed", false)} places={places} loadingLocations={false} />); });
  expect([...host.querySelectorAll(".dhw-elsewhere li strong")].map((row) => row.textContent)).toEqual(["Comet Pi", "Panda", "Starbucks"]);
});

it.each([
  ["Open. Closes at 9:00pm.", true, "Open · Closes at 9 PM"],
  ["Open until 8:00 PM", true, "Open · until 8 PM"],
  ["Closed. Opens at 4:30pm.", false, "Closed now · Opens at 4:30 PM"],
  ["4:30 p.m. – 9:00 p.m.", true, "Open · 4:30 PM–9 PM"],
])("says the hall's state once for %s", async (hours, open, text) => {
  snapshots.set("2026-11-14", menuFor("2026-11-14"));
  await act(async () => { root.render(<DhwMenuPanel location={place("Dining Hall West", hours, open)} loadingLocations={false} />); });
  expect(statusLine().textContent).toBe(text);
});

it.each([
  ["an hour later", "2026-11-15T03:30:00Z", "2026-11-15T04:30:00Z"], // 9:30 to 10:30 p.m.
  ["just after midnight", "2026-11-15T05:55:00Z", "2026-11-15T06:05:00Z"], // 11:55 p.m. to 12:05 a.m.
])("drops an old status %s when refreshes keep failing", async (_name, read, later) => {
  for (const day of ["2026-11-14", "2026-11-15"]) snapshots.set(day, menuFor(day));
  vi.setSystemTime(new Date(read));
  const show = (statusAt: string) => act(async () => { root.render(<DhwMenuPanel statusAt={statusAt} location={place("Dining Hall West", "4:30 p.m. – 12:00 a.m.", true)} loadingLocations={false} />); });
  await show(read);
  expect(statusLine().textContent).toContain("Open");
  vi.setSystemTime(new Date(later));
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(statusLine().textContent).toMatch(/Nov 1[45]/);
  expect(statusLine().hasAttribute("data-open")).toBe(false);
  // A new answer brings it back.
  await show(later);
  expect(statusLine().textContent).toContain("Open");
});

const EMPTY = { date: "2026-11-14", unavailable: false, sourceUrl: "", periods: [] };
const DOWN = { ...EMPTY, unavailable: true };
async function resumeAfter(minutes: number) {
  vi.setSystemTime(Date.now() + minutes * 60_000);
  // Both events fire when an installed app comes back.
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("focus")); });
}

it.each([["unavailable", DOWN, 1.1], ["unposted", EMPTY, 31]])("loads a menu that was %s when the app comes back, without a loading flash", async (_name, first, minutes) => {
  fetchMock.mockResolvedValue(first as never);
  await mount();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await resumeAfter(0.5);
  expect(fetchMock).toHaveBeenCalledTimes(1);

  let finish!: (value: unknown) => void;
  fetchMock.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }) as never);
  await resumeAfter(minutes);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock).toHaveBeenLastCalledWith("2026-11-14", "/menu/2026-11-14", expect.objectContaining({ force: true }));
  expect(host.querySelector(".utd-campus-loading")).toBeNull();
  expect(buttonNamed("Try again")).not.toBeNull();
  await act(async () => { finish(menuFor("2026-11-14")); });
  expect(host.textContent).toContain("Breakfast eggs");
});

it("recovers from a failed request when the app comes back", async () => {
  fetchMock.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(menuFor("2026-11-14") as never);
  await mount();
  expect(host.textContent).toContain("The menu couldn’t load");
  await resumeAfter(2);
  expect(host.textContent).toContain("Breakfast eggs");
  expect(host.textContent).not.toContain("The menu couldn’t load");
});

it("asks nothing for a fresh menu, and refreshes an old one without losing the chosen meal", async () => {
  snapshots.set("2026-11-14", menuFor("2026-11-14"));
  await mount();
  await click(buttonNamed("Lunch"));
  await click(station("Pizza"));
  await resumeAfter(5);
  expect(fetchMock).toHaveBeenCalledTimes(1);

  snapshots.delete("2026-11-14"); // Past its half hour.
  fetchMock.mockResolvedValueOnce(menuFor("2026-11-14", "Breakfast eggs", "Fresh lunch pasta") as never);
  await resumeAfter(31);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(host.textContent).toContain("Fresh lunch pasta");
  expect(isOpen("Pizza")).toBe(true);

  // Still down: the dishes stay, and the next return clears the notice.
  fetchMock.mockResolvedValueOnce(DOWN as never).mockResolvedValueOnce(menuFor("2026-11-14") as never);
  await resumeAfter(31);
  expect(host.textContent).toContain("Showing saved dishes");
  expect(isOpen("Pizza")).toBe(true);
  await resumeAfter(2);
  expect(host.textContent).not.toContain("Showing saved dishes");
});

it("does not repeat a retry each time Dining is shown again", async () => {
  fetchMock.mockResolvedValueOnce(DOWN as never).mockImplementation(async (key) => { snapshots.set(key, menuFor("2026-11-14")); return menuFor("2026-11-14") as never; });
  const show = (mode: "visible" | "hidden") => act(async () => { root.render(<Activity mode={mode}><DhwMenuPanel loadingLocations={false} /></Activity>); });
  await show("visible");
  await resumeAfter(2);
  expect(host.textContent).toContain("Breakfast eggs");
  await show("hidden");
  await show("visible");
  expect(fetchMock).toHaveBeenLastCalledWith("2026-11-14", expect.anything(), expect.objectContaining({ force: false }));
});
