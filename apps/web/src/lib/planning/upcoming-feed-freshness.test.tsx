// @vitest-environment jsdom
// Uses the real client cache, so it covers what is stored and reused as well as what the hook shows.
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";

vi.mock("@/lib/storage/workspace", () => ({ WORKSPACE_HEADER: "x-workspace", getWorkspaceId: () => "test-workspace" }));

const NOW = new Date(2026, 9, 29, 12);
const none: never[] = [];
type Hook = typeof import("./use-upcoming-calendar-data").useUpcomingCalendarData;
let root: Root;
let snapshot: ReturnType<Hook>;
let full: { ok: boolean; body: unknown };
let ai: { ok: boolean; body: unknown };
let fullRequests = 0;

function listing(id: string): { events: UtdEventCandidate[] } {
  return { events: [{
    externalId: id, title: id, start: "2027-01-01T15:00:00.000Z", end: "2027-01-01T16:00:00.000Z",
    allDay: false, url: "https://example.com/event", sourceIds: [],
  }] };
}

const shown = () => snapshot.response?.events?.map((event) => event.externalId);
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(1); });

/** Each launch loads the modules fresh, like reopening the app with only saved storage. */
async function launch() {
  vi.resetModules();
  const { useUpcomingCalendarData } = await import("./use-upcoming-calendar-data");
  function Harness() {
    const value = useUpcomingCalendarData({
      anchorDate: NOW, weekStartsOn: 1, calendarEvents: none, workSessions: none, tasks: none, selected: null,
    });
    useEffect(() => { snapshot = value; }, [value]);
    return null;
  }
  root = createRoot(document.createElement("div"));
  await act(async () => { root.render(createElement(Harness)); });
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  localStorage.clear();
  fullRequests = 0;
  full = { ok: true, body: listing("first") };
  ai = { ok: true, body: { events: [] } };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const reply = url.startsWith("/api/upcoming/events") ? ai : full;
    if (url === "/api/integrations/utd/events?days=60") fullRequests += 1;
    return { ok: reply.ok, status: reply.ok ? 200 : 503, json: async () => reply.body };
  }));
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Upcoming feed freshness", () => {
  it("treats an unavailable answer as a failed refresh and keeps the saved events", async () => {
    const unavailable = { events: [], unavailable: true, message: "Live UT Dallas events are temporarily unavailable." };
    await launch();
    expect(shown()).toEqual(["first"]);

    full = { ok: true, body: unavailable };
    await act(async () => { await snapshot.load(true); });
    expect(snapshot.loadError).toBe(true);
    expect(shown()).toEqual(["first"]);

    await settle();
    act(() => root.unmount());
    await launch();
    expect(shown()).toEqual(["first"]);
  });

  it("never shows an unavailable answer as an empty list when nothing is saved", async () => {
    full = { ok: true, body: { events: [], unavailable: true } };
    await launch();
    expect(snapshot.response).toBeNull();
    expect(snapshot.loadError).toBe(true);
  });

  it("keeps AI picks when a later AI request answers with an error", async () => {
    ai = { ok: true, body: listing("ai-pick") };
    await launch();
    expect(snapshot.aiEvents.map((event) => event.externalId)).toEqual(["ai-pick"]);
    ai = { ok: false, body: { error: "unavailable" } };
    await act(async () => { await snapshot.load(true); });
    await settle();
    expect(snapshot.aiEvents.map((event) => event.externalId)).toEqual(["ai-pick"]);
  });

  it("fetches again on launch once the saved events are over five minutes old", async () => {
    await launch();
    expect(fullRequests).toBe(1);
    act(() => root.unmount());

    vi.setSystemTime(NOW.getTime() + 4 * 60_000);
    await launch();
    expect(fullRequests).toBe(1);
    act(() => root.unmount());

    full = { ok: true, body: listing("updated") };
    vi.setSystemTime(NOW.getTime() + 60 * 60_000);
    await launch();
    expect(fullRequests).toBe(2);
    expect(shown()).toEqual(["updated"]);
  });

  it("fetches again when the app returns to the foreground after five minutes", async () => {
    await launch();
    full = { ok: true, body: listing("updated") };
    const resume = () => act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(1);
    });
    await resume();
    expect(fullRequests).toBe(1);

    vi.setSystemTime(NOW.getTime() + 8 * 60 * 60_000);
    await resume();
    expect(fullRequests).toBe(2);
    expect(shown()).toEqual(["updated"]);
  });
});
