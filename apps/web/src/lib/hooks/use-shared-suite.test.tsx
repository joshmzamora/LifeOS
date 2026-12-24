// @vitest-environment jsdom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHARED_CHORE_LIMIT, parseSuiteOperation, projectSuite, type SuiteSnapshot } from "@/lib/storage/shared-suite";
import { generateInstances, suitePeriodWindow } from "@/lib/suite/suite-model";
import { useSharedSuite, type SharedSuite } from "./use-shared-suite";

vi.mock("@/lib/storage/shared-suite-live", () => ({
  connectSharedSuite: (_: unknown, onConnection: (live: boolean) => void) => { onConnection(true); return () => undefined; },
}));

let root: Root;
let host: HTMLDivElement;
let suite: SharedSuite;
let server: SuiteSnapshot;
let online: boolean;
let channels: Array<{ onmessage: (() => void) | null }>;

function apply(value: unknown) {
  const op = parseSuiteOperation(value)!;
  server = { ...server, ...projectSuite(server, op, new Date().toISOString()), revision: server.revision + 1 };
}
async function settle(ms = 50) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}
function Probe() {
  const value = useSharedSuite();
  useEffect(() => { suite = value; });
  return null;
}

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date("2026-12-10T18:00:00Z"), toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame"] });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  localStorage.setItem("lifeos.personal-profile.v1", "josh");
  server = { revision: 1, epochMonday: "2026-12-07", instances: generateInstances(["2026-12-07"], ["2026-12"]), xpEvents: [] };
  online = true;
  vi.stubGlobal("fetch", vi.fn(async (_: string, init: RequestInit) => {
    if (!online) throw new TypeError("offline");
    if (init.method === "POST") apply(JSON.parse(init.body as string));
    return Response.json(server);
  }));
  channels = [];
  vi.stubGlobal("BroadcastChannel", class {
    onmessage: (() => void) | null = null;
    constructor() { channels.push(this); }
    postMessage() {
      for (const other of channels) if (other !== this) setTimeout(() => other.onmessage?.(), 10);
    }
    close() { channels = channels.filter((channel) => channel !== this); }
  });
  host = document.createElement("div");
  root = createRoot(host);
  await act(async () => root.render(createElement(Probe)));
  await settle();
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("shared suite sync", () => {
  it("queues one completion for two rapid taps and warns when storage is full", async () => {
    const trash = server.instances.find(item => item.templateId === "trash-mon")!;
    online = false;
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    try {
      await act(async () => {
        suite.completeInstance(trash.id, "josh");
        suite.completeInstance(trash.id, "josh");
      });
      expect(suite.status).toContain("Keep Pod open");
    } finally { full.mockRestore(); }
    online = true;
    vi.mocked(fetch).mockClear();
    await act(async () => suite.retry());
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(suite.status).toBe("All changes saved");
  });

  it("keeps a roommate's completion when an offline tap and its undo replay late", async () => {
    const trash = server.instances.find((item) => item.templateId === "trash-mon")!;
    online = false;
    await act(async () => suite.completeInstance(trash.id, "josh"));
    await settle(5000);
    await act(async () => suite.uncompleteInstance(trash.id, "josh"));
    apply({ id: "joel-tap", kind: "complete-instance", instanceId: trash.id, actor: "joel", at: Date.now() });

    online = true;
    await settle(5000);
    expect(suite.status).toBe("All changes saved");
    expect(server.instances.find((item) => item.id === trash.id)!.completedBy).toBe("joel");
    expect(server.xpEvents.map((event) => [event.actor, event.xp])).toEqual([["joel", 10]]);
  });

  it("does not let two open tabs refresh each other forever", async () => {
    const second = createRoot(document.createElement("div"));
    await act(async () => second.render(createElement(Probe)));
    await settle(1000);
    const before = vi.mocked(fetch).mock.calls.length;
    await settle(20_000);
    expect(vi.mocked(fetch).mock.calls.length - before).toBe(0);

    // A change in one tab still reaches the other.
    const trash = server.instances.find((item) => item.templateId === "trash-mon")!;
    await act(async () => suite.completeInstance(trash.id, "josh"));
    await settle(1000);
    expect(vi.mocked(fetch).mock.calls.length - before).toBe(3); // save, confirm, other tab
    await act(async () => second.unmount());
  });

  it("still delivers a change when this device cannot store it", async () => {
    const trash = server.instances.find((item) => item.templateId === "trash-mon")!;
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    online = false;
    await act(async () => suite.completeInstance(trash.id, "josh"));
    expect(suite.snapshot.instances.find((item) => item.id === trash.id)!.completedBy).toBe("josh");
    online = true;
    await settle(5000);
    full.mockRestore();
    expect(server.instances.find((item) => item.id === trash.id)!.completedBy).toBe("josh");
    expect(server.xpEvents).toHaveLength(1);
    expect(suite.status).toBe("All changes saved");
  });
});

describe("a phone with a wrong clock", () => {
  it.each(["2027-02-10T18:00:00Z", "1970-01-02T00:00:00Z"])("delivers and undoes a completion from %s", async (clock) => {
    const trash = server.instances.find((item) => item.templateId === "trash-mon")!;
    const done = () => suite.snapshot.instances.find((item) => item.id === trash.id)!.completedBy;
    const real = "2026-12-10T18:00:00.000Z";
    vi.mocked(fetch).mockImplementation(async (_, init) => {
      if (!online) throw new TypeError("offline");
      if (init?.method === "POST") server = { ...server, ...projectSuite(server, parseSuiteOperation(JSON.parse(init.body as string))!, real), revision: server.revision + 1 };
      return Response.json(server);
    });
    vi.setSystemTime(new Date(clock));
    online = false;
    await act(async () => suite.completeInstance(trash.id, "josh"));
    const shown = suite.snapshot;
    await settle(5000);
    expect(suite.snapshot).toBe(shown);
    await act(async () => suite.uncompleteInstance(trash.id, "josh"));
    online = true;
    await settle(5000);
    expect(suite.status).toBe("All changes saved");
    expect([done(), server.instances.find((item) => item.id === trash.id)!.completedBy]).toEqual([null, null]);

    await act(async () => suite.completeInstance(trash.id, "josh"));
    await settle();
    expect(done()).toBe("josh");
    expect(server.instances.find((item) => item.id === trash.id)!.completedAt).toBe(real);
    await act(async () => suite.uncompleteInstance(trash.id, "josh"));
    await settle();
    expect([done(), server.xpEvents.reduce((sum, { xp }) => sum + xp, 0)]).toEqual([null, 0]);
  });
});

describe("moving an original chore to the shared list", () => {
  const draft = { kind: "save-chore", choreId: "task:1", title: "Dishes", assignee: null, repeat: "once" } as const;
  it("keeps the original offline and confirms one copy on retry", async () => {
    online = false;
    await act(async () => { await expect(suite.copyChore(draft)).rejects.toThrow("pending"); });
    expect(suite.snapshot.chores).toHaveLength(1);
    online = true;
    await act(async () => { await suite.copyChore(draft); });
    expect(server.chores).toMatchObject([{ id: "task:1", title: "Dishes" }]);
  });
  it("tells when the suite has the copy, and sharing again keeps a roommate's changes", async () => {
    online = false;
    await act(async () => { await expect(suite.copyChore(draft)).rejects.toThrow("pending"); });
    expect(suite.confirmedChores).toBeNull();
    online = true;
    await settle(5000);
    expect(suite.confirmedChores).toMatchObject([{ id: "task:1" }]);
    apply({ id: "arav-edit", kind: "save-chore", choreId: "task:1", title: "Dishes", assignee: "arav", repeat: "weekly" });
    await act(async () => { await suite.copyChore(draft); });
    expect(server.chores).toMatchObject([{ id: "task:1", assignee: "arav", repeat: "weekly" }]);
    // Offline, what it last saw proves nothing: a roommate may have removed it.
    online = false;
    await act(async () => { await expect(suite.copyChore(draft)).rejects.toThrow("pending"); });
  });
  it("keeps the original if a roommate filled the last slot before sync", async () => {
    server.chores = Array.from({ length: SHARED_CHORE_LIMIT }, (_, i) => ({
      id: "other:" + i, title: "Laundry", assignee: null, repeat: "weekly", completedAt: null, completedBy: null,
    }));
    await act(async () => { await expect(suite.copyChore(draft)).rejects.toThrow("confirm"); });
    await act(async () => { await expect(suite.copyChore(draft)).rejects.toThrow("full"); });
  });
});

describe("opening an old saved copy offline", () => {
  it("shows this week's chores, keeps what was done, and pays a tap once", async () => {
    server = { ...server, instances: generateInstances(["2026-12-07", "2026-12-14"], ["2026-12", "2027-01"]) };
    const old = server.instances.find((item) => item.id === "weekly:2026-12-07:vacuum")!;
    await settle(2000);
    await act(async () => suite.completeInstance(old.id, "joel"));
    await settle(2000);
    await act(async () => root.unmount());

    vi.setSystemTime(new Date("2026-12-31T18:00:00Z"));
    online = false;
    root = createRoot(host);
    await act(async () => root.render(createElement(Probe)));
    await settle();
    const week = suite.snapshot.instances.filter((item) => item.periodKey === "2026-12-28");
    expect(week).toHaveLength(6);
    expect(suite.snapshot.instances.find((item) => item.id === old.id)!.completedBy).toBe("joel");
    await act(async () => suite.completeInstance(week[0].id, "josh"));
    expect(suite.snapshot.instances.find((item) => item.id === week[0].id)!.completedBy).toBe("josh");
    // Only what the Worker sent is saved.
    expect(Object.keys(localStorage).map((key) => key.includes("snapshot") ? localStorage.getItem(key) : "").join()).not.toContain("2026-12-28");

    const { weekMondays, monthKeys } = suitePeriodWindow(new Date());
    server = { ...server, instances: [...server.instances, ...generateInstances(weekMondays, monthKeys).filter((item) => !server.instances.some(({ id }) => id === item.id))] };
    online = true;
    await settle(5000);
    expect(suite.snapshot).toEqual(server);
    expect(server.xpEvents.map(({ actor, refId }) => [actor, refId])).toEqual([["joel", old.id], ["josh", week[0].id]]);
  });
});
