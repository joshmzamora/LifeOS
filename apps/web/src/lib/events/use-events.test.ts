// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { loadAllEvents, useEvents } from "./use-events";

const event = (id: string) => ({
  externalId: id, title: `Event ${id}`, start: "2027-01-05T15:00:00.000Z", end: "2027-01-05T16:00:00.000Z",
  allDay: false, url: `https://example.com/${id}`, sourceIds: [],
});
const titles = async () => (await loadAllEvents()).map(({ title }) => title).sort();

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("shows campus events while Dallas is down, and part of the campus calendar only when no full list is saved", async () => {
  vi.useFakeTimers();
  const partial = { events: [event("club")], incomplete: true };
  const answers: object[] = [partial, { events: [event("campus"), event("club")] }, partial];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.includes("/api/events/dallas") ? new Response(null, { status: 503 }) : Response.json(answers.shift())));
  expect(await titles()).toEqual(["Event club"]);
  expect(await titles()).toEqual(["Event campus", "Event club"]);
  await vi.advanceTimersByTimeAsync(20 * 60_000);
  expect(await titles()).toEqual(["Event campus", "Event club"]);
  expect(answers).toEqual([]);
});

it("tries again by itself while the app stays open, and at once when the connection is back", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.setSystemTime(new Date("2030-01-01T18:00:00Z"));
  let up = false;
  const fetch = vi.fn(async (url: string) => up ? Response.json({ events: url.includes("dallas") ? [event("dallas")] : [event("campus")] }) : Promise.reject(new TypeError("offline")));
  vi.stubGlobal("fetch", fetch);
  let state!: ReturnType<typeof useEvents>;
  const root = createRoot(document.createElement("div"));
  const Harness = () => { state = useEvents(); return null; };
  await act(async () => { root.render(createElement(Harness)); });
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(state).toMatchObject({ problem: true });
  const before = fetch.mock.calls.length;
  await act(async () => { await vi.advanceTimersByTimeAsync(31_000); });
  expect(fetch.mock.calls.length).toBeGreaterThan(before);
  up = true;
  await act(async () => { window.dispatchEvent(new Event("online")); await vi.advanceTimersByTimeAsync(10); });
  expect(state.problem).toBe(false);
  expect(state.events?.map(({ title }) => title).sort()).toEqual(["Event campus", "Event dallas"]);
  const settled = fetch.mock.calls.length;
  await act(async () => { await vi.advanceTimersByTimeAsync(4 * 60_000); });
  expect(fetch.mock.calls.length).toBe(settled);
  act(() => root.unmount());
});

it("shows one cached calendar before the other feed or the patience timer settles", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.setSystemTime(new Date("2032-02-01T18:00:00Z"));
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.includes("dallas")
    ? new Response(null, { status: 503 }) : Response.json({ events: [event("saved")] })));
  await loadAllEvents(true);
  const root = createRoot(document.createElement("div"));
  let state!: ReturnType<typeof useEvents>;
  const Harness = () => { state = useEvents(); return null; };
  try {
    await act(async () => { root.render(createElement(Harness)); });
    expect(state.waiting).toBe(true);
    expect(state.events?.map(item => item.title)).toEqual(["Event saved"]);
  } finally {
    act(() => root.unmount());
  }
});
