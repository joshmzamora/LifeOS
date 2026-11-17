// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCalendarProfileCompare } from "./use-calendar-profile-compare";

const { fetchDay, mobileLayout } = vi.hoisted(() => ({
  fetchDay: vi.fn(),
  mobileLayout: { value: false },
}));
vi.mock("@/lib/calendar-compare-layout", () => ({
  usesMobileCalendarCompare: () => mobileLayout.value,
}));
vi.mock("@/lib/planning/calendar-profile-compare-data", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/planning/calendar-profile-compare-data")>(),
  selectedCalendarDate: () => new Date(2026, 10, 2),
  profileEventsForDay: fetchDay,
}));

let host: HTMLDivElement;
let root: Root;

function Harness({ mode }: { mode: "desktop" | "mobile" }) {
  const comparison = useCalendarProfileCompare(mode);
  return createElement("div", { "data-loading": String(comparison.loading) },
    createElement("button", {
      onClick: () => comparison.setDate((date) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1)),
    }, "Next day"),
    ...comparison.visibleSchedules.josh.map((event) => createElement("span", { key: event.key }, event.title)),
  );
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addListener() {}, removeListener() {} }));
  localStorage.clear();
  fetchDay.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

for (const mode of ["desktop", "mobile"] as const) {
  describe(`${mode} calendar comparison`, () => {
    it("hides the previous day's events until the requested day's schedule resolves", async () => {
      mobileLayout.value = mode === "mobile";
      let finishTuesday!: (events: unknown[]) => void;
      const tuesday = new Promise<unknown[]>((resolve) => { finishTuesday = resolve; });
      fetchDay.mockImplementation((_profile: string, date: Date) =>
        date.getDate() === 2
          ? Promise.resolve([{ key: "monday", title: "Monday class", category: "UT Dallas", start: new Date(2026, 10, 2, 9), end: new Date(2026, 10, 2, 10) }])
          : tuesday);

      await act(async () => root.render(createElement(Harness, { mode })));
      await act(async () => window.dispatchEvent(new Event("lifeos:open-calendar-profile-compare")));
      expect(host.textContent).toContain("Monday class");

      await act(async () => (host.querySelector("button") as HTMLButtonElement).click());
      expect(host.firstElementChild?.getAttribute("data-loading")).toBe("true");
      expect(host.textContent).not.toContain("Monday class");

      await act(async () => finishTuesday([{ key: "tuesday", title: "Tuesday class", category: "UT Dallas", start: new Date(2026, 10, 3, 9), end: new Date(2026, 10, 3, 10) }]));
      expect(host.firstElementChild?.getAttribute("data-loading")).toBe("false");
      expect(host.textContent).toContain("Tuesday class");
      expect(host.textContent).not.toContain("Monday class");
    });
  });
}
