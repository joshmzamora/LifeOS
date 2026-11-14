/** @vitest-environment jsdom */
import { act } from "react";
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
vi.mock("@/lib/integrations/utd/client-view-cache", () => ({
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

beforeEach(() => {
  snapshots.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-14T14:00:00Z"));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (key) => snapshots.get(key) as never);
  host = document.createElement("div");
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("shows the nearest meal with one food station open and accessible meal switches", async () => {
  snapshots.set("2026-11-14", menuFor("2026-11-14"));
  await mount();

  expect(host.textContent).toContain("Breakfast eggs");
  expect(host.textContent).not.toContain("Toast");
  expect(host.textContent).not.toContain("Hot sauce");
  expect(host.querySelector<HTMLButtonElement>('.dhw-period-tabs button[aria-pressed="true"]')?.textContent).toContain("Breakfast");

  await click(buttonNamed("Lunch2"));
  expect(host.textContent).toContain("Lunch pasta");
  expect(host.textContent).not.toContain("Cheese slice");
  await click(buttonNamed("Pizza1"));
  expect(host.textContent).toContain("Cheese slice");
});

it("switches cached dates immediately and returns to today in one tap", async () => {
  snapshots.set("2026-11-14", menuFor("2026-11-14"));
  snapshots.set("2026-11-15", menuFor("2026-11-15", "Sunday waffles"));
  await mount();

  await click(host.querySelector<HTMLButtonElement>('button[aria-label="Next day"]'));
  expect(host.textContent).toContain("Sunday waffles");
  expect(host.textContent).not.toContain("Breakfast eggs");
  await click(buttonNamed("Back to today"));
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
  expect(host.textContent).toContain("Dining service offline");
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
  expect(host.textContent).not.toContain("Menu temporarily unavailable");
  await act(async () => { finishRetry(menuFor("2026-11-14", "Updated eggs")); });
  expect(host.textContent).toContain("Updated eggs");
  expect(host.textContent).not.toContain("Showing saved dishes");
});
