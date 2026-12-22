// @vitest-environment jsdom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchClientViewSnapshot,
  readClientViewSnapshot,
} from "@/lib/integrations/utd/client-view-cache";
import { useUpcomingCalendarData } from "./use-upcoming-calendar-data";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import type { Task, WorkSession } from "@lifeos/core";
import { buildUpcomingWeekModel } from "./upcoming-calendar-data";

vi.mock("@/lib/integrations/utd/client-view-cache", async (original) => ({
  ...await original<typeof import("@/lib/integrations/utd/client-view-cache")>(),
  UPCOMING_PREVIEW_CACHE: { key: "preview", url: "/preview", maxAgeMs: 1000 },
  UPCOMING_FULL_CACHE: { key: "full", url: "/full", maxAgeMs: 1000 },
  readClientViewSnapshot: vi.fn(() => null),
  fetchClientViewSnapshot: vi.fn(),
}));
vi.mock("@/lib/storage/workspace", () => ({
  WORKSPACE_HEADER: "x-workspace",
  getWorkspaceId: () => "test-workspace",
}));

type Snapshot = ReturnType<typeof useUpcomingCalendarData>;
type Feed = { events: UtdEventCandidate[] };
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const anchorDate = new Date(2026, 9, 29, 12);
const calendarEvents: never[] = [];
const emptyWorkSessions: WorkSession[] = [];
const emptyTasks: Task[] = [];
let root: Root;
let host: HTMLDivElement;
let snapshot: Snapshot;

function Harness({
  currentAnchor = anchorDate,
  currentWorkSessions = emptyWorkSessions,
  currentTasks = emptyTasks,
}: {
  currentAnchor?: Date;
  currentWorkSessions?: WorkSession[];
  currentTasks?: Task[];
}) {
  const value = useUpcomingCalendarData({
    anchorDate: currentAnchor,
    weekStartsOn: 1,
    calendarEvents,
    workSessions: currentWorkSessions,
    tasks: currentTasks,
    selected: null,
  });
  // Expose committed hook state to the test only after React finishes rendering.
  useEffect(() => { snapshot = value; }, [value]);
  return null;
}
function feed(id: string): Feed {
  return { events: [{
    externalId: id,
    title: `Event ${id}`,
    start: "2027-01-01T15:00:00.000Z",
    end: "2027-01-01T16:00:00.000Z",
    allDay: false,
    url: "https://example.com/event",
    sourceIds: [],
  }] };
}
function eventId() {
  return snapshot.response?.events?.[0]?.externalId;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ events: [] }),
  }));
  vi.mocked(readClientViewSnapshot).mockReturnValue(null);
  vi.mocked(fetchClientViewSnapshot).mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
});
afterEach(() => {
  if (root) act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
async function mount() {
  root = createRoot(host);
  await act(async () => { root.render(createElement(Harness)); });
}

describe("Upcoming discovery request safety", () => {
  it("shows a readable feed error, offers retry and clears it after a successful refresh", async () => {
    vi.mocked(fetchClientViewSnapshot).mockRejectedValue(new Error("LifeOS data request failed (503)."));
    await mount();
    await act(async () => { await snapshot.load(true); });
    expect(snapshot.loadError).toBe(true);
    expect(snapshot.message).toBe("Could not update Upcoming events. Try again.");
    expect(snapshot.response).toBeNull();

    vi.mocked(fetchClientViewSnapshot).mockResolvedValue({ events: [] } as never);
    await act(async () => { await snapshot.load(true); });
    expect(snapshot.loadError).toBe(false);
    expect(snapshot.message).toBeNull();
    expect(snapshot.response).toEqual({ events: [] });
  });
  it("says when part of the campus calendar is missing, without replacing a full list", async () => {
    vi.mocked(fetchClientViewSnapshot).mockImplementation(async (key: string) =>
      key === "full" ? { ...feed("partial"), incomplete: true } : { events: [] });
    await mount();
    await act(async () => { await vi.runOnlyPendingTimersAsync(); });
    expect(eventId()).toBe("partial");
    expect(snapshot).toMatchObject({ loadError: true, message: "Some UTD events couldn’t load. Try again." });

    vi.mocked(fetchClientViewSnapshot).mockResolvedValue(feed("full"));
    await act(async () => { await snapshot.load(true); });
    expect(snapshot).toMatchObject({ loadError: false, message: null });
    vi.mocked(fetchClientViewSnapshot).mockResolvedValue({ ...feed("partial"), incomplete: true });
    await act(async () => { await snapshot.load(true); });
    expect(eventId()).toBe("full");
    expect(snapshot.loadError).toBe(true);
  });

  it("never shrinks the list to a shorter part of it", async () => {
    const part = (...ids: string[]) => ({ events: ids.flatMap((id) => feed(id).events) });
    const preview = deferred<Feed>();
    vi.mocked(fetchClientViewSnapshot).mockImplementation((key: string) =>
      key === "full" ? Promise.resolve({ ...part("a", "b"), incomplete: true }) : preview.promise);
    await mount();
    await act(async () => { await vi.runOnlyPendingTimersAsync(); });
    await act(async () => { preview.resolve(part("a")); });
    expect(snapshot.response?.events).toHaveLength(2);

    vi.mocked(fetchClientViewSnapshot).mockImplementation(async (key: string) =>
      key === "full" ? { ...part("club"), incomplete: true } : part("a", "b", "c"));
    await act(async () => { await snapshot.load(true); });
    expect(snapshot.response?.events).toHaveLength(3);
  });

  it("reports failed availability, keeps unverified events visible, and retries successfully", async () => {
    const candidate = {
      ...feed("retry").events[0],
      start: "2026-10-29T15:00:00.000Z",
      end: "2026-10-29T16:00:00.000Z",
    };
    vi.mocked(fetchClientViewSnapshot).mockResolvedValue({ events: [candidate] } as never);
    let availabilityCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (url, options?: RequestInit) => {
      if (url === "/api/calendar/availability") {
        availabilityCalls += 1;
        if (availabilityCalls === 1) throw new Error("Network unavailable");
        const body = JSON.parse(String(options?.body)) as { ranges: Array<{ id: string; start: string; end: string }> };
        return { ok: true, json: async () => ({
          results: body.ranges.map((range) => ({ ...range, free: true, conflicts: [] })),
        }) };
      }
      return { ok: true, json: async () => ({ events: [] }) };
    }));
    await mount();
    await act(async () => { await snapshot.load(true); await Promise.resolve(); });
    expect(snapshot.weekAvailabilityLoading).toBe(false);
    expect(snapshot.weekAvailabilityResolved).toBe(false);
    expect(snapshot.weekAvailabilityError).toBe(true);
    const filtered = buildUpcomingWeekModel({
      officialEvents: [candidate], aiEvents: [], calendarEvents, days: snapshot.days,
      filter: "all", query: "", hideAdded: true, freeOnly: true,
      weekAvailabilityResolved: snapshot.weekAvailabilityResolved,
      availabilityById: snapshot.availabilityById,
    });
    expect(filtered.filtered).toEqual([candidate]);

    await act(async () => { snapshot.retryWeekAvailability(); await Promise.resolve(); });
    expect(availabilityCalls).toBe(2);
    expect(snapshot.weekAvailabilityError).toBe(false);
    expect(snapshot.weekAvailabilityResolved).toBe(true);
    expect(snapshot.availabilityById.retry?.free).toBe(true);
  });

  it("invalidates availability after a work-session or task snapshot changes", async () => {
    const candidate = {
      ...feed("session-change").events[0],
      start: "2026-10-29T15:00:00.000Z",
      end: "2026-10-29T16:00:00.000Z",
    };
    vi.mocked(fetchClientViewSnapshot).mockResolvedValue({ events: [candidate] } as never);
    let availabilityCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (url, options?: RequestInit) => {
      if (url === "/api/calendar/availability") {
        availabilityCalls += 1;
        const body = JSON.parse(String(options?.body)) as { ranges: Array<{ id: string; start: string; end: string }> };
        return { ok: true, json: async () => ({
          results: body.ranges.map((range) => ({ ...range, free: availabilityCalls === 1, conflicts: [] })),
        }) };
      }
      return { ok: true, json: async () => ({ events: [] }) };
    }));
    await mount();
    await act(async () => { await snapshot.load(true); await Promise.resolve(); });
    expect(snapshot.availabilityById["session-change"]?.free).toBe(true);
    await act(async () => {
      root.render(createElement(Harness, { currentWorkSessions: [{} as WorkSession] }));
      await Promise.resolve();
    });
    expect(snapshot.availabilityById["session-change"]?.free).toBe(false);
    await act(async () => {
      root.render(createElement(Harness, { currentWorkSessions: [{} as WorkSession], currentTasks: [{} as Task] }));
      await Promise.resolve();
    });
    expect(availabilityCalls).toBe(3);
  });

  it("rejects incomplete availability results instead of reporting zero conflicts", async () => {
    const candidate = {
      ...feed("missing").events[0],
      start: "2026-10-29T15:00:00.000Z",
      end: "2026-10-29T16:00:00.000Z",
    };
    vi.mocked(fetchClientViewSnapshot).mockResolvedValue({ events: [candidate] } as never);
    vi.stubGlobal("fetch", vi.fn(async (url) => (
      url === "/api/calendar/availability"
        ? { ok: true, json: async () => ({ results: [] }) }
        : { ok: true, json: async () => ({ events: [] }) }
    )));
    await mount();
    await act(async () => { await snapshot.load(true); await Promise.resolve(); });
    expect(snapshot.weekAvailabilityError).toBe(true);
    expect(snapshot.weekAvailabilityResolved).toBe(false);
    expect(snapshot.availabilityById).toEqual({});
  });

  it("restores cached availability after navigating through an empty week", async () => {
    const firstWeekEvent = {
      ...feed("first-week").events[0],
      start: "2026-10-29T15:00:00.000Z",
      end: "2026-10-29T16:00:00.000Z",
    };
    vi.mocked(fetchClientViewSnapshot).mockResolvedValue({ events: [firstWeekEvent] } as never);
    const availabilityRequests: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url, options?: RequestInit) => {
      if (url === "/api/calendar/availability") {
        const body = JSON.parse(String(options?.body)) as {
          ranges: Array<{ id: string; start: string; end: string }>;
        };
        availabilityRequests.push(...body.ranges.map((range) => range.id));
        return {
          ok: true,
          json: async () => ({
            results: body.ranges.map((range) => ({ ...range, free: true, conflicts: [] })),
          }),
        };
      }
      return { ok: true, json: async () => ({ events: [] }) };
    }));
    await mount();
    await act(async () => { await snapshot.load(true); await Promise.resolve(); });
    expect(snapshot.availabilityById["first-week"]?.free).toBe(true);

    await act(async () => {
      root.render(createElement(Harness, { currentAnchor: new Date(2026, 10, 5, 12) }));
      await Promise.resolve();
    });
    expect(snapshot.availabilityById).toEqual({});

    await act(async () => {
      root.render(createElement(Harness, { currentAnchor: anchorDate }));
      await Promise.resolve();
    });
    expect(snapshot.availabilityById["first-week"]?.free).toBe(true);
    expect(availabilityRequests).toEqual(["first-week"]);
  });

  it("ignores stale results and completion from an older load", async () => {
    const older = deferred<Feed>();
    const newer = deferred<Feed>();
    let fullCalls = 0;
    vi.mocked(fetchClientViewSnapshot).mockImplementation((key) => (
      key === "preview" ? Promise.resolve(feed("preview"))
        : (++fullCalls === 1 ? older.promise : newer.promise)
    ) as never);
    await mount();

    await act(async () => {
      void snapshot.load(false);
      void snapshot.load(true);
      await Promise.resolve();
    });
    expect(fullCalls).toBe(2);
    expect(snapshot.refreshing).toBe(true);

    await act(async () => { newer.resolve(feed("new")); await Promise.resolve(); });
    expect(eventId()).toBe("new");
    expect(snapshot.refreshing).toBe(false);

    await act(async () => { older.resolve(feed("old")); await Promise.resolve(); });
    expect(eventId()).toBe("new");
    expect(snapshot.loading).toBe(false);
  });

  it("keeps a cached full listing visible while the preview and refresh load", async () => {
    vi.mocked(readClientViewSnapshot).mockImplementation((key) => (
      key === "full" ? feed("cached-full") : null
    ) as never);
    const pending = deferred<Feed>();
    vi.mocked(fetchClientViewSnapshot).mockImplementation((key) => (
      key === "preview" ? Promise.resolve(feed("small-preview")) : pending.promise
    ) as never);
    await mount();
    expect(eventId()).toBe("cached-full");

    await act(async () => { void snapshot.load(true); await Promise.resolve(); });
    expect(eventId()).toBe("cached-full");
    expect(snapshot.refreshing).toBe(true);
    expect(vi.mocked(fetchClientViewSnapshot).mock.calls.map(([key]) => key)).toEqual(["full"]);

    await act(async () => { pending.resolve(feed("updated-full")); await Promise.resolve(); });
    expect(eventId()).toBe("updated-full");
  });

  it("does not re-read the full cache on unrelated renders or fetch a preview after full results", async () => {
    vi.mocked(fetchClientViewSnapshot).mockResolvedValue(feed("full") as never);
    await mount();
    const initialReads = vi.mocked(readClientViewSnapshot).mock.calls.length;
    await act(async () => { await snapshot.load(true); });
    expect(vi.mocked(fetchClientViewSnapshot).mock.calls.map(([key]) => key)).toEqual(["preview", "full"]);
    await act(async () => { await snapshot.load(true); });
    expect(vi.mocked(fetchClientViewSnapshot).mock.calls.map(([key]) => key)).toEqual(["preview", "full", "full"]);
    expect(vi.mocked(readClientViewSnapshot).mock.calls.length).toBe(initialReads);
  });

  it("aborts obsolete availability requests when changing weeks", async () => {
    const candidate = {
      ...feed("abort").events[0],
      start: "2026-10-29T15:00:00.000Z",
      end: "2026-10-29T16:00:00.000Z",
    };
    vi.mocked(fetchClientViewSnapshot).mockResolvedValue({ events: [candidate] } as never);
    const signals: AbortSignal[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url, options?: RequestInit) => {
      if (url === "/api/calendar/availability") {
        if (options?.signal) signals.push(options.signal);
        return new Promise<Response>(() => undefined);
      }
      return { ok: true, json: async () => ({ events: [] }) };
    }));
    await mount();
    await act(async () => { await snapshot.load(true); });
    expect(signals.length).toBe(1);
    expect(signals[0].aborted).toBe(false);
    await act(async () => {
      root.render(createElement(Harness, { currentAnchor: new Date(2026, 10, 5, 12) }));
    });
    expect(signals[0].aborted).toBe(true);
  });

  it("loads the full feed even if the preview and optional AI request fail", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("AI unavailable")));
    vi.mocked(fetchClientViewSnapshot).mockImplementation((key) => (
      key === "preview" ? Promise.reject(new Error("Preview unavailable"))
        : Promise.resolve(feed("full-feed"))
    ) as never);
    await mount();
    await act(async () => { await snapshot.load(); });
    expect(eventId()).toBe("full-feed");
    expect(snapshot.message).toBeNull();
    expect(snapshot.loading).toBe(false);
  });
  it("finishes the full feed without waiting for optional AI discovery", async () => {
    const pendingAi = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn(() => pendingAi.promise));
    vi.mocked(fetchClientViewSnapshot).mockImplementation((key) => (
      Promise.resolve(feed(key === "preview" ? "preview" : "full-feed"))
    ) as never);
    await mount();

    await act(async () => { await snapshot.load(true); });
    expect(eventId()).toBe("full-feed");
    expect(snapshot.loading).toBe(false);
    expect(snapshot.refreshing).toBe(false);
    expect(snapshot.aiEvents).toEqual([]);

    await act(async () => {
      pendingAi.resolve({ ok: true, json: async () => feed("late-ai") } as Response);
      await Promise.resolve();
    });
    expect(snapshot.aiEvents[0]?.externalId).toBe("late-ai");
  });

  it("ignores AI discovery from a superseded refresh", async () => {
    const olderAi = deferred<Response>();
    const newerAi = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn()
      .mockImplementationOnce(() => olderAi.promise)
      .mockImplementationOnce(() => newerAi.promise));
    vi.mocked(fetchClientViewSnapshot).mockImplementation((key) => (
      Promise.resolve(feed(key === "preview" ? "preview" : "full-feed"))
    ) as never);
    await mount();

    await act(async () => {
      await snapshot.load(false);
      await snapshot.load(true);
    });
    await act(async () => {
      newerAi.resolve({ ok: true, json: async () => feed("new-ai") } as Response);
      await Promise.resolve();
    });
    expect(snapshot.aiEvents[0]?.externalId).toBe("new-ai");

    await act(async () => {
      olderAi.resolve({ ok: true, json: async () => feed("old-ai") } as Response);
      await Promise.resolve();
    });
    expect(snapshot.aiEvents[0]?.externalId).toBe("new-ai");
  });

  it("finishes full loading while preview is pending and ignores a late preview", async () => {
    const preview = deferred<Feed>();
    vi.mocked(fetchClientViewSnapshot).mockImplementation((key) => (
      key === "preview" ? preview.promise : Promise.resolve(feed("full-feed"))
    ) as never);
    await mount();

    await act(async () => { await snapshot.load(true); });
    expect(eventId()).toBe("full-feed");
    expect(snapshot.loading).toBe(false);
    expect(snapshot.refreshing).toBe(false);

    await act(async () => {
      preview.resolve(feed("late-preview"));
      await Promise.resolve();
    });
    expect(eventId()).toBe("full-feed");
  });


});
