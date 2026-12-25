/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CampusStatusResponse, DiningResponse } from "./utd-campus-types";
import { UtdHoursPanel } from "./utd-hours-panel";

let host: HTMLDivElement;
let root: Root;

function dining(days: Array<["monday" | "tuesday", string]>): DiningResponse {
  return {
    schedule: days.map(([id, label]) => ({ id, label, items: [{ area: "Student Union (SU)", venue: "Crave", windows: ["11:00 a.m. – 8:00 p.m."], closed: false }] })),
    locations: [{ area: "Student Union (SU)", venue: "Crave", hours: "", open: true, closingSoon: false, boost: false, deliveryRobot: false, sourceIds: ["utd-auxiliary"] }],
    openNow: [], unavailable: false, message: null, fetchedAt: "", sourceUrl: "",
  };
}

const render = (response: DiningResponse | null, loading = false) =>
  act(async () => root.render(<UtdHoursPanel campus={null} dining={response} loading={loading} onOpenDining={() => {}} />));
const button = (text: string) => [...host.querySelectorAll("button")].find((item) => item.textContent?.startsWith(text))!;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  host = document.createElement("div");
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  ["the Open now filter", () => button("Open now")],
  ["today in the day list", () => host.querySelector<HTMLButtonElement>(".hours-day-strip button")!],
])("keeps following today after midnight when %s was used", async (_name, control) => {
  vi.setSystemTime(new Date("2026-12-14T18:00:00Z")); // Monday noon in Dallas
  await render(dining([["monday", "Monday, Dec 14"], ["tuesday", "Tuesday, Dec 15"]]));
  await act(async () => control().click());
  expect(host.textContent).toContain("Crave");

  vi.setSystemTime(new Date("2026-12-15T18:00:00Z"));
  await render(dining([["tuesday", "Tuesday, Dec 15"], ["monday", "Monday, Dec 21"]]));
  expect(host.querySelector("summary strong")?.textContent).toBe("Today");
  expect(host.textContent).toContain("Crave");
});

it.each([["Library hours", "McDermott Library"], ["Recreation hours", "Rec Center West"]])("%s shows a place that is closed, and clearing hides closed places again", async (shortcut, name) => {
  vi.setSystemTime(new Date("2026-12-14T18:00:00Z"));
  const closed = { hoursToday: "Closed", open: false };
  const campus: CampusStatusResponse = {
    library: { id: "library", name: "McDermott Library", ...closed }, recreation: [{ id: "rec-center-west", name: "Rec Center West", ...closed }], fetchedAt: "", sources: {},
  };
  await act(async () => root.render(<UtdHoursPanel campus={campus} dining={dining([["monday", "Monday, Dec 14"]])} loading={false} onOpenDining={() => {}} />));
  const rows = () => [...host.querySelectorAll(".hours-facility-rail article strong")].map((row) => row.textContent);
  expect(rows()).toEqual([]);
  await act(async () => button(shortcut).click());
  expect(rows()).toEqual([name]);
  await act(async () => button("Clear search").click());
  expect(rows()).toEqual([]);
  await act(async () => button(shortcut).click());
  await act(async () => button("Open now").click());
  expect(button("Show closed").getAttribute("aria-pressed")).toBe("false");
});

it("never says zero when neither source has answered", async () => {
  await render(null, true);
  expect([...host.querySelectorAll(".hours-overview strong")].map((count) => count.textContent)).toEqual(["–", "–"]);
  await render(null);
  expect(host.querySelector(".hours-overview")).toBeNull();
  expect(host.textContent).not.toContain("No matching places");
  expect(host.textContent).not.toContain("0 dining locations");
});
