/** @vitest-environment jsdom */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PersonalProfileBootstrap } from "./personal-profile-bootstrap";

const mocks = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  getSnapshot: vi.fn(),
  requestManualProposal: vi.fn(),
  requestApply: vi.fn(),
  readSource: "worker" as "worker" | "cache",
}));

vi.mock("@/lib/storage/profile-storage", () => ({
  mountedDeviceLink: () => null,
  deviceLinkKey: (id: string) => `lifeos.profile-workspace.${id}.linked.v1`,
  profileLocalStorage: () => ({
    getItem: (key: string) => mocks.storage.get(key) ?? null,
    setItem: (key: string, value: string) => { mocks.storage.set(key, value); },
  }),
}));
vi.mock("@/lib/personalization/personal-profile", () => ({
  PERSONAL_PROFILE_STORAGE_KEY: "lifeos.personal-profile.v1",
  resolvePersonalProfile: () => ({
    id: "josh",
    version: 4,
    label: "Josh",
    events: [
      {
        title: "Class",
        start: "2026-08-24T10:00:00-05:00",
        end: "2026-08-24T11:00:00-05:00",
        category: "UT Dallas",
        schedulingType: "fixed",
        notes: "Section A",
        recurrence: { frequency: "weekly", interval: 1, daysOfWeek: [1, 3] },
      },
      {
        title: "Personal",
        start: "2026-08-25T16:00:00-05:00",
        end: "2026-08-25T17:00:00-05:00",
        category: "Other",
        schedulingType: "fixed",
      },
    ],
    retired: { events: ["Sleep"], routines: ["Lunch"] },
    routines: [
      { title: "Study", daysOfWeek: [1], estimatedMinutes: 30, preferredWindow: { start: "16:00", end: "17:00" }, schedulingType: "flexible", active: true },
    ],
  }),
}));
vi.mock("@/lib/storage/workspace", () => ({ getWorkspaceId: () => "workspace_test" }));
vi.mock("@/lib/storage/worker-repository", () => ({
  WorkerLifeOSRepository: class {
    get lastReadSource() { return mocks.readSource; }
    getSnapshot() { return mocks.getSnapshot(); }
  },
}));
vi.mock("@/lib/commands/life-change-client", () => ({
  requestManualProposal: (...args: unknown[]) => mocks.requestManualProposal(...args),
  requestApplyLifeChangeProposal: (...args: unknown[]) => mocks.requestApply(...args),
}));
vi.mock("./calendar-visibility-controls", () => ({ CalendarVisibilityControls: () => null }));

type Intent = { kind: string; eventId?: string; entityId?: string; event?: { title: string; start: string; end: string }; patch?: { title: string }; routine?: { title: string } };
type Snapshot = { events: Array<Record<string, unknown>>; routines: Array<Record<string, unknown>> };
const storageKey = "lifeos.personal-profile.seed.workspace_test.josh.v4";
let snapshot: Snapshot;
let roots: Array<{ root: Root; host: HTMLDivElement }>;
let proposed: Map<string, Intent>;
let nextProposal: number;

async function renderBootstrap(): Promise<void> {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push({ root, host });
  await act(async () => {
    root.render(createElement(PersonalProfileBootstrap));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function unmountBootstraps(): Promise<void> {
  await act(async () => {
    for (const entry of roots) entry.root.unmount();
  });
  for (const entry of roots) entry.host.remove();
  roots = [];
}

function dispatchedKinds(): string[] {
  return mocks.requestManualProposal.mock.calls.map((call) => (call[0] as Intent).kind);
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.storage.clear();
  mocks.readSource = "worker";
  snapshot = { events: [], routines: [] };
  roots = [];
  proposed = new Map();
  nextProposal = 0;
  mocks.getSnapshot.mockReset().mockImplementation(async () => structuredClone(snapshot));
  mocks.requestManualProposal.mockReset().mockImplementation(async (intent: Intent) => {
    const id = `proposal-${++nextProposal}`;
    proposed.set(id, intent);
    return { id };
  });
  mocks.requestApply.mockReset().mockImplementation(async (id: string) => {
    const intent = proposed.get(id)!;
    if (intent.kind === "create_event") {
      snapshot.events.push({ ...intent.event, id, start: new Date(intent.event!.start).toISOString(), end: new Date(intent.event!.end).toISOString() });
    } else if (intent.kind === "update_event") {
      const event = snapshot.events.find((entry) => entry.id === intent.eventId);
      if (event) Object.assign(event, intent.patch);
    } else if (intent.kind === "delete_entity") {
      snapshot.events = snapshot.events.filter((entry) => entry.id !== intent.entityId);
      snapshot.routines = snapshot.routines.filter((entry) => entry.id !== intent.entityId);
    } else if (intent.kind === "create_routine") {
      snapshot.routines.push({ ...intent.routine, id });
    }
    return { status: "applied" };
  });
  Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
});

afterEach(async () => {
  await unmountBootstraps();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "locks");
});

describe("PersonalProfileBootstrap seed", () => {
  it("seeds one authoritative snapshot, marks completion and skips subsequent mounts", async () => {
    await renderBootstrap();
    expect(dispatchedKinds()).toEqual(["create_event", "create_event", "create_routine"]);
    expect(mocks.storage.get(storageKey)).toBe("done");
    expect(mocks.getSnapshot).toHaveBeenCalledTimes(1);

    await renderBootstrap();
    expect(mocks.getSnapshot).toHaveBeenCalledTimes(1);
    expect(dispatchedKinds()).toHaveLength(3);
  });

  it("removes retired routines and events once, and leaves everything else", async () => {
    snapshot.events.push({ id: "sleep", title: "Sleep" }, { id: "party", title: "Birthday" });
    snapshot.routines.push({ id: "lunch", title: "Lunch" }, { id: "mine", title: "Lunch with Joel" });
    await renderBootstrap();
    expect(snapshot.events.map((event) => event.title)).toEqual(["Birthday", "Class", "Personal"]);
    expect(snapshot.routines.map((routine) => routine.title)).toEqual(["Lunch with Joel", "Study"]);
    const calls = dispatchedKinds().length;
    await renderBootstrap();
    expect(dispatchedKinds()).toHaveLength(calls);
  });

  it("resumes an interrupted seed without creating the already applied event again", async () => {
    const apply = mocks.requestApply.getMockImplementation()!;
    mocks.requestApply.mockImplementationOnce(apply).mockImplementationOnce(async () => { throw new Error("connection failed"); });
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await renderBootstrap();
    expect(mocks.storage.has(storageKey)).toBe(false);
    expect(snapshot.events.map((event) => event.title)).toEqual(["Class"]);
    expect(warning).toHaveBeenCalledTimes(1);

    await renderBootstrap();
    expect(dispatchedKinds()).toEqual(["create_event", "create_event", "create_event", "create_routine"]);
    expect(snapshot.events.map((event) => event.title)).toEqual(["Class", "Personal"]);
    expect(mocks.storage.get(storageKey)).toBe("done");
  });

  it("does not update identical Josh class events, including equivalent UTC timestamps", async () => {
    snapshot.events.push({
      id: "existing-class", title: "Class", start: "2026-08-24T15:00:00.000Z", end: "2026-08-24T16:00:00.000Z",
      category: "UT Dallas", schedulingType: "fixed", notes: "Section A",
      recurrence: { daysOfWeek: [1, 3], interval: 1, frequency: "weekly" },
    });
    await renderBootstrap();
    expect(dispatchedKinds()).toEqual(["create_event", "create_routine"]);
    expect(mocks.storage.get(storageKey)).toBe("done");
  });

  it("updates a changed Josh class schedule only once", async () => {
    snapshot.events.push({
      id: "existing-class", title: "Class", start: "2026-08-24T14:00:00.000Z", end: "2026-08-24T16:00:00.000Z",
      category: "UT Dallas", schedulingType: "fixed", notes: "Section A",
      recurrence: { frequency: "weekly", interval: 1, daysOfWeek: [1, 3] },
    });
    await renderBootstrap();
    expect(dispatchedKinds()).toEqual(["update_event", "create_event", "create_routine"]);
    expect(mocks.requestManualProposal.mock.calls[0][0]).toMatchObject({ kind: "update_event", eventId: "existing-class" });
  });

  it("never commits the marker using a stale offline IndexedDB snapshot", async () => {
    mocks.readSource = "cache";
    snapshot.events.push({ title: "Class" }, { title: "Personal" });
    snapshot.routines.push({ title: "Study" });
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await renderBootstrap();
    expect(mocks.getSnapshot).toHaveBeenCalledTimes(1);
    expect(dispatchedKinds()).toEqual([]);
    expect(mocks.storage.has(storageKey)).toBe(false);
    expect(warning).toHaveBeenCalledTimes(1);
    mocks.readSource = "worker";
    await renderBootstrap();
    expect(mocks.storage.get(storageKey)).toBe("done");
  });

  it("leaves the marker unset when the Worker is unavailable and retries on the next mount", async () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.getSnapshot.mockRejectedValueOnce(new Error("Worker unavailable"));

    await renderBootstrap();
    expect(mocks.storage.has(storageKey)).toBe(false);
    expect(dispatchedKinds()).toEqual([]);
    expect(warning).toHaveBeenCalledTimes(1);

    await renderBootstrap();
    expect(mocks.storage.get(storageKey)).toBe("done");
    expect(dispatchedKinds()).toEqual(["create_event", "create_event", "create_routine"]);
    expect(mocks.getSnapshot).toHaveBeenCalledTimes(2);
  });

  it("publishes the final refresh only after all seed proposals are applied", async () => {
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const apply = mocks.requestApply.getMockImplementation()!;
    mocks.requestApply.mockImplementationOnce(apply).mockImplementationOnce(async (id: string) => {
      await waiting;
      return apply(id);
    });
    const pageshow = vi.fn();
    window.addEventListener("pageshow", pageshow);

    await act(async () => {
      const host = document.createElement("div");
      document.body.append(host);
      const root = createRoot(host);
      roots.push({ root, host });
      root.render(createElement(PersonalProfileBootstrap));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(mocks.storage.has(storageKey)).toBe(false);
    expect(pageshow).not.toHaveBeenCalled();

    release();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(mocks.storage.get(storageKey)).toBe("done");
    expect(pageshow).toHaveBeenCalledTimes(1);
    window.removeEventListener("pageshow", pageshow);
  });

  it("serializes simultaneous tabs with Web Locks and rechecks completion under the lock", async () => {
    let previous: Promise<void> = Promise.resolve();
    const request = vi.fn(async (_key: string, callback: () => Promise<void>) => {
      const waiting = previous;
      let release!: () => void;
      previous = new Promise<void>((resolve) => { release = resolve; });
      await waiting;
      try { await callback(); } finally { release(); }
    });
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });

    await act(async () => {
      const first = document.createElement("div");
      const second = document.createElement("div");
      document.body.append(first, second);
      const root1 = createRoot(first);
      const root2 = createRoot(second);
      roots.push({ root: root1, host: first }, { root: root2, host: second });
      root1.render(createElement(PersonalProfileBootstrap));
      root2.render(createElement(PersonalProfileBootstrap));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(request).toHaveBeenCalledTimes(2);
    expect(mocks.getSnapshot).toHaveBeenCalledTimes(1);
    expect(dispatchedKinds()).toEqual(["create_event", "create_event", "create_routine"]);
    expect(mocks.storage.get(storageKey)).toBe("done");
  });
});
