// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StatDays, StatsChange, StatsPerson } from "./pod-stats";
import { AWAY_MS, SETTLE_MS } from "./visits";

const DAY = "2027-01-20";
const START = new Date(2027, 0, 20, 10, 0, 0);
type Count = Extract<StatsChange, { kind: "count" }>;

/** The Worker, as far as an app can tell. `lose`: it saves, but the answer never arrives. */
let worker: { up: boolean; lose: boolean; status: number; you?: StatsPerson; sent: StatsChange[]; days: StatDays; ids: Set<string> };
let count: typeof import("./count");
let stop: () => void;

function visible(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
  document.dispatchEvent(new Event("visibilitychange"));
}
/** Pod starts again, with what this device saved. */
async function launch() {
  stop?.();
  vi.resetModules();
  count = await import("./count");
  stop = count.startCounting();
}
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const open = async (screen: Parameters<typeof count.showScreen>[0], stay = SETTLE_MS) => { count.showScreen(screen); await wait(stay); };
const waiting = () => (JSON.parse(localStorage.getItem("pod.stats.v1.josh") ?? "{}") as { days?: StatDays }).days?.[DAY] ?? {};

beforeEach(async () => {
  vi.useFakeTimers({ now: START });
  localStorage.clear();
  localStorage.setItem("lifeos.personal-profile.v1", "josh");
  window.history.replaceState(null, "", "/?view=upcoming");
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  worker = { up: true, lose: false, status: 200, sent: [], days: {}, ids: new Set() };
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    if (!worker.up) throw new TypeError("offline");
    if (worker.status !== 200) return new Response("{}", { status: worker.status });
    if (!init.body) return Response.json({ people: worker.you ? { josh: { ...worker.you, days: worker.days } } : {}, used: [] });
    const change = JSON.parse(init.body as string) as StatsChange;
    worker.sent.push(change);
    if (change.kind === "told") worker.you ??= { counting: true, since: DAY, round: 0 };
    if (change.kind === "off") worker.you = { ...worker.you!, counting: false, round: worker.you!.round + 1 };
    if (change.kind === "on") worker.you = { ...worker.you!, counting: true };
    if (change.kind === "delete") { worker.you = { ...worker.you!, round: worker.you!.round + 1 }; worker.days = {}; }
    if (change.kind === "count" && worker.you?.counting && change.round === worker.you.round && !worker.ids.has(change.id)) {
      worker.ids.add(change.id);
      for (const [day, names] of Object.entries(change.days)) for (const [name, times] of Object.entries(names)) {
        const saved = (worker.days[day] ??= {}) as Record<string, number>;
        saved[name] = (saved[name] ?? 0) + times;
      }
    }
    if (worker.lose) throw new TypeError("connection lost");
    return Response.json({ you: worker.you });
  });
  await launch();
});
afterEach(() => { stop(); vi.useRealTimers(); vi.unstubAllGlobals(); });

/** Someone who has seen the note, on Events. */
async function told() {
  await open("calendar");
  count.noteSeen();
  await wait(10);
}

describe("before the note", () => {
  it("counts nothing, and asks for the note once the Worker says it is new", async () => {
    await open("calendar");
    await open("gym");
    count.countUse("set-log");
    expect(count.countingState()).toMatchObject({ told: false, tell: false, counting: false });
    await wait(10_000);
    expect(count.countingState()).toMatchObject({ tell: true });
    expect(worker.sent).toEqual([]);
    count.noteSeen();
    await wait(10);
    // Gym was open before the note, so the next screen is the first.
    expect(waiting()).toEqual({});
    await open("tide");
    expect(waiting()).toEqual({ tide: 1 });
  });
  it("skips the note when it was seen on another phone, and keeps that phone's choice", async () => {
    worker.you = { counting: false, since: DAY, round: 3 };
    await wait(10_000);
    expect(count.countingState()).toEqual({ person: "josh", told: true, tell: false, counting: false });
  });
  it("stays silent with a Worker that doesn't know about stats", async () => {
    worker.status = 404;
    await wait(20 * 60_000);
    expect(count.countingState()).toMatchObject({ told: false, tell: false });
  });
});

describe("visits", () => {
  beforeEach(told);
  it("counts added favorites only while listening", () => {
    const dish = (added: boolean) => window.dispatchEvent(new CustomEvent("pod-dishes", { detail: { added } }));
    dish(true);
    dish(false);
    stop();
    dish(true);
    expect(waiting()).toEqual({ "dish-heart": 1 });
  });
  it("counts screens that are opened, not ones passed on the way", async () => {
    await open("gym");
    await open("tide", 300);
    await open("dining", 300);
    await open("chores");
    await open("gym");
    await open("gym");
    expect(waiting()).toEqual({ gym: 2, chores: 1 });
  });
  it("doesn't count a swipe that is let go of", async () => {
    await open("settings");
    document.documentElement.dataset.lifeosMove = "swipe";
    await open("calendar", 5_000);
    count.showScreen("settings");
    delete document.documentElement.dataset.lifeosMove;
    await wait(5_000);
    await count.sendCounts();
    expect(worker.days).toEqual({ [DAY]: { settings: 1 } });
  });
  it("counts a reload only after a while away", async () => {
    await open("gym");
    visible("hidden");
    await launch();
    visible("visible");
    await open("gym");
    // A quick relaunch opens Events by itself.
    await launch();
    await open("calendar");
    expect(worker.days[DAY]).toEqual({ gym: 1 });
    expect(waiting()).toEqual({});
    visible("hidden");
    await wait(AWAY_MS);
    visible("visible");
    await wait(SETTLE_MS);
    expect(waiting()).toEqual({ calendar: 1 });
  });
  it("counts playing with one thing once a visit, and other uses each time", async () => {
    await open("tide");
    for (let times = 0; times < 5; times += 1) { count.countUse("tide-pet"); count.countUse("set-log"); }
    await open("settings");
    await open("tide");
    count.countUse("tide-pet");
    expect(waiting()).toMatchObject({ "tide-pet": 2, "set-log": 5 });
  });
  it("counts nobody but the three, and only in the app itself", async () => {
    window.history.replaceState(null, "", "/get/demo?view=tide");
    expect(count.countedPerson()).toBeNull();
    window.history.replaceState(null, "", "/");
    expect(count.countedPerson()).toBe("josh");
    for (const other of ["none", "sam"]) {
      localStorage.setItem("lifeos.personal-profile.v1", other);
      await launch();
      expect(count.countedPerson()).toBeNull();
      await open("gym");
      count.countUse("look");
      count.noteSeen();
      expect(count.setCounting(true)).toBe(false);
      expect(Object.keys(localStorage).filter((key) => key.startsWith("pod.stats") && key !== "pod.stats.v1.josh")).toEqual([]);
    }
  });
});

describe("sending", () => {
  beforeEach(told);
  const counts = () => worker.sent.filter((change): change is Count => change.kind === "count");
  it("sends when Pod goes to the background, with nothing but names, days and numbers", async () => {
    await open("gym");
    count.countUse("set-log");
    visible("hidden");
    await wait(10);
    expect(counts()).toEqual([{ kind: "count", id: expect.stringMatching(/^[\w-]{36}$/), round: 0, days: { [DAY]: { gym: 1, "set-log": 1 } } }]);
    expect(await count.sendCounts()).toBe(true);
    expect(counts()).toHaveLength(1);
  });
  it("counts once when the answer is lost, also after a restart", async () => {
    await open("gym");
    worker.lose = true;
    expect(await count.sendCounts()).toBe(false);
    await open("tide");
    await launch();
    expect(await count.sendCounts()).toBe(false);
    worker.lose = false;
    expect(await count.sendCounts()).toBe(true);
    expect(worker.days).toEqual({ [DAY]: { gym: 1, tide: 1 } });
    expect(new Set(counts().map(({ id }) => id)).size).toBe(2);
  });
  it("keeps counting offline, through midnight and with an older Worker", async () => {
    worker.up = false;
    await open("gym");
    expect(await count.sendCounts()).toBe(false);
    vi.setSystemTime(new Date(2027, 0, 21, 9));
    await open("tide");
    worker.up = true;
    worker.status = 404;
    expect(await count.sendCounts()).toBe(false);
    worker.status = 200;
    expect(await count.sendCounts()).toBe(true);
    expect(worker.days).toEqual({ [DAY]: { gym: 1 }, "2027-01-21": { tide: 1 } });
  });
  it("gives up only on a batch the Worker will never take", async () => {
    await open("gym");
    worker.status = 400;
    await count.sendCounts();
    worker.status = 200;
    await open("tide");
    await count.sendCounts();
    expect(worker.days).toEqual({ [DAY]: { tide: 1 } });
  });
  it("turning off stops at once, drops what was waiting and reaches the Worker later", async () => {
    await open("gym");
    worker.up = false;
    expect(count.setCounting(false)).toBe(true);
    await open("tide");
    worker.up = true;
    expect(await count.sendCounts()).toBe(true);
    expect(worker.you).toMatchObject({ counting: false });
    expect(worker.days).toEqual({});
    count.setCounting(true);
    await wait(10);
    await open("dining");
    await count.sendCounts();
    expect(worker.days).toEqual({ [DAY]: { dining: 1 } });
  });
  it("follows a choice made on another phone", async () => {
    await open("gym");
    worker.you = { ...worker.you!, counting: false, round: 1 };
    await count.sendCounts();
    expect(count.countingState().counting).toBe(false);
    await open("tide");
    expect(waiting()).toEqual({});
    expect(worker.days).toEqual({});
  });
  it("deletes here and on the Worker, and says so when it couldn't", async () => {
    await open("gym");
    worker.up = false;
    await expect(count.deleteCounts()).rejects.toThrow();
    worker.up = true;
    await count.deleteCounts();
    expect(worker.days).toEqual({});
    await open("tide");
    await count.sendCounts();
    expect(worker.days).toEqual({ [DAY]: { tide: 1 } });
  });
  it("does nothing, quietly, when the device can't save", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    await open("gym");
    expect(() => count.countUse("look")).not.toThrow();
    await count.sendCounts();
    expect(counts()).toEqual([]);
    vi.restoreAllMocks();
  });
});
