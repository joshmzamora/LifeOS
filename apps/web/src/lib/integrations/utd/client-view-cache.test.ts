import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchClientViewSnapshot, readClientViewSnapshot } from "./client-view-cache";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("LifeOS client view cache", () => {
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
});
