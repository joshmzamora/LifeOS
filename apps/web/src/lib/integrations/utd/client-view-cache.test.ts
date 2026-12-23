import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchClientViewSnapshot, isCacheableDiningMenu, readClientViewSnapshot, warmLifeOSView, DINING_STATUS_CACHE, UPCOMING_FULL_CACHE } from "./client-view-cache";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("LifeOS client view cache", () => {
  it("keeps the last working dining hours on a 200 outage and permits another retry", async () => {
    const { key, url, maxAgeMs } = DINING_STATUS_CACHE;
    const good = { locations: [{ venue: "DHW" }], openNow: [], schedule: [] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(good))
      .mockResolvedValueOnce(Response.json({ unavailable: true }))
      .mockResolvedValueOnce(Response.json({ ...good, updated: true })));
    const load = () => fetchClientViewSnapshot(key, url, { force: true, maxAgeMs });
    await load();
    await expect(load()).rejects.toThrow("Hours unavailable");
    expect(readClientViewSnapshot(key, maxAgeMs)).toEqual(good);
    await expect(load()).resolves.toMatchObject({ updated: true });
  });

  it("prunes expired menu snapshots without touching fresh menus or other state", async () => {
    const prefix = "lifeos.profile-state.josh.v1:lifeos.view-cache.v1:";
    const expired = JSON.stringify({ savedAt: Date.now() - 25 * 60 * 60_000, value: {} });
    const fresh = JSON.stringify({ savedAt: Date.now(), value: {} });
    const values = new Map([
      ["lifeos.personal-profile.v1", "josh"],
      [prefix + "utd-menu:old", expired],
      [prefix + "utd-menu:fresh", fresh],
      [prefix + "utd-campus-status", expired],
      ["lifeos.profile-state.joel.v1:lifeos.view-cache.v1:utd-menu:old", expired],
    ]);
    vi.stubGlobal("window", {
      localStorage: {
        get length() { return values.size; },
        key: (index: number) => [...values.keys()][index] ?? null,
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
      },
      setTimeout: (callback: () => void) => callback(),
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ periods: [] }) }));
    await fetchClientViewSnapshot("utd-menu:cleanup-test", "/menu", { maxAgeMs: 1000, force: true });
    expect(values.has(prefix + "utd-menu:old")).toBe(false);
    expect(values.get(prefix + "utd-menu:fresh")).toBe(fresh);
    expect(values.get(prefix + "utd-campus-status")).toBe(expired);
    expect(values.get("lifeos.profile-state.joel.v1:lifeos.view-cache.v1:utd-menu:old")).toBe(expired);
    expect(values.has(prefix + "utd-menu:cleanup-test")).toBe(true);
  });
  it("retains the last good daily menu when the provider returns HTTP 200 unavailable", async () => {
    const key = `dining-last-good-${Date.now()}`;
    const today = "2026-11-14";
    const good = { date: today, unavailable: false, periods: [{
      id: "lunch", name: "Lunch", categories: [{
        id: "grill", name: "Grill", items: [{ id: "burger", name: "Burger", labels: [] }],
      }],
    }] };
    const outage = { date: today, unavailable: true, periods: [] };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => good })
      .mockResolvedValueOnce({ ok: true, json: async () => outage });
    vi.stubGlobal("fetch", fetchMock);
    const options = { maxAgeMs: 30 * 60_000, shouldCache: (value: unknown) => isCacheableDiningMenu(value, today) };

    await expect(fetchClientViewSnapshot(key, "/menu", options)).resolves.toEqual(good);
    await expect(fetchClientViewSnapshot(key, "/menu", { ...options, force: true })).resolves.toEqual(outage);
    expect(readClientViewSnapshot(key, 24 * 60 * 60_000)).toEqual(good);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(isCacheableDiningMenu({ ...good, date: "2026-11-15" }, today)).toBe(false);
  });
  it("rejects malformed persisted Dining payloads before the panel renders them", () => {
    const today = "2026-11-14";
    expect(isCacheableDiningMenu({ unavailable: false, date: today, periods: [{ id: "breakfast", name: "Breakfast", categories: null }] }, today)).toBe(false);
    expect(isCacheableDiningMenu({ unavailable: false, date: today, periods: [{ id: "breakfast", name: "Breakfast", categories: [
      { id: "grill", name: "Grill", items: [{ id: "egg", name: "Eggs", labels: null }] },
    ] }] }, today)).toBe(false);
  });
  it("shares one in-flight request and serves its result immediately", async () => {
    const key = `dedupe-${Date.now()}`;
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ events: [{ id: "one" }] }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const first = fetchClientViewSnapshot<{ events: Array<{ id: string }> }>(key, "/data", { maxAgeMs: 60_000 });
    const second = fetchClientViewSnapshot<{ events: Array<{ id: string }> }>(key, "/data", { maxAgeMs: 60_000 });

    await expect(first).resolves.toEqual({ events: [{ id: "one" }] });
    await expect(second).resolves.toEqual({ events: [{ id: "one" }] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(readClientViewSnapshot(key, 60_000)).toEqual({ events: [{ id: "one" }] });
  });

  it("lets dining display same-day stale data without treating it as fresh", () => {
    const key = `expired-${Date.now()}`;
    const values = new Map<string, string>();
    values.set(`lifeos.view-cache.v1:${key}`, JSON.stringify({ savedAt: Date.now() - 10_000, value: { stale: true } }));
    values.set("lifeos.personal-profile.v1", "josh");
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (name: string) => values.get(name) ?? null,
      },
    });

    expect(readClientViewSnapshot(key, 1_000)).toBeNull();
    expect(readClientViewSnapshot(key, 24 * 60 * 60_000)).toEqual({ stale: true });
  });

  it("rejects future-dated snapshots so clock corrections cannot freeze stale data", () => {
    const key = `future-${Date.now()}`;
    const values = new Map<string, string>([
      ["lifeos.personal-profile.v1", "josh"],
      [`lifeos.profile-state.josh.v1:lifeos.view-cache.v1:${key}`, JSON.stringify({
        savedAt: Date.now() + 60 * 60_000,
        value: { status: "old" },
      })],
    ]);
    vi.stubGlobal("window", {
      localStorage: { getItem: (name: string) => values.get(name) ?? null },
    });

    expect(readClientViewSnapshot(key, 5 * 60_000)).toBeNull();
  });

  it("uses a newer persisted snapshot when this tab's memory copy has expired", () => {
    const key = `other-tab-${Date.now()}`;
    const storageKey = `lifeos.profile-state.josh.v1:lifeos.view-cache.v1:${key}`;
    const values = new Map<string, string>([
      ["lifeos.personal-profile.v1", "josh"],
      [storageKey, JSON.stringify({ savedAt: Date.now() - 5_000, value: { status: "old" } })],
    ]);
    vi.stubGlobal("window", {
      localStorage: { getItem: (name: string) => values.get(name) ?? null },
    });

    expect(readClientViewSnapshot(key, 10_000)).toEqual({ status: "old" });
    values.set(storageKey, JSON.stringify({ savedAt: Date.now(), value: { status: "new" } }));
    expect(readClientViewSnapshot(key, 1_000)).toEqual({ status: "new" });
  });

  it("treats denied browser storage reads as a cache miss", () => {
    const key = `denied-${Date.now()}`;
    vi.stubGlobal("window", {
      localStorage: {
        getItem(name: string) {
          if (name === "lifeos.personal-profile.v1") return "josh";
          throw new Error("Storage denied");
        },
      },
    });

    expect(readClientViewSnapshot(key, 60_000)).toBeNull();
  });
  it("starts the full Upcoming warm-up even when the preview never settles", () => {
    const fetchMock = vi.fn((url: string) => (
      url.includes("pages=1")
        ? new Promise<Response>(() => undefined)
        : Promise.resolve({
          ok: true,
          json: async () => ({ events: [{ id: "full" }] }),
        })
    ));
    vi.stubGlobal("fetch", fetchMock);

    warmLifeOSView("upcoming");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledWith(UPCOMING_FULL_CACHE.url, { cache: "default", signal: expect.any(AbortSignal) });
  });


});
