// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const io = vi.hoisted(() => ({
  hydrate: vi.fn(),
  queue: vi.fn(),
  flush: vi.fn(),
}));

vi.mock("@/lib/storage/profile-storage", () => ({
  profileLocalStorage: () => window.localStorage,
}));

vi.mock("@/lib/gym/gym-model", () => ({
  gymStateFromSnapshot: (state: unknown) => state,
  loadGymState: () => {
    const raw = window.localStorage.getItem("lifeos.gym.v1");
    return raw ? JSON.parse(raw) : {
      version: 1, unit: "lb", routines: [], customExercises: [],
      activeWorkout: null, history: [], bodyweight: [], location: null,
    };
  },
  saveGymState: (state: unknown) => {
    window.localStorage.setItem("lifeos.gym.v1", JSON.stringify(state));
    return true;
  },
  isGymState: (value: unknown) => Boolean(
    value && typeof value === "object" && (value as { version?: unknown }).version === 1
      && Array.isArray((value as { history?: unknown }).history),
  ),
}));

vi.mock("@/lib/academics/academic-workspace", () => ({
  ACADEMIC_WORKSPACE_CHANGED_EVENT: "lifeos:academic-workspace-changed",
  loadAcademicWorkspace: (storage: Storage) => {
    const raw = storage.getItem("lifeos.academics.v1");
    return raw ? JSON.parse(raw) : {
      version: 2, courses: [], sections: [], work: [], syllabus: [], grades: [],
    };
  },
}));

vi.mock("@/lib/preferences/preferences", () => ({
  preferencesToSync: (storage: Storage) => {
    const raw = storage.getItem("lifeos.preferences");
    // Like the real one-time migration, reading missing preferences saves the defaults.
    if (!raw) storage.setItem("lifeos.preferences", JSON.stringify({ theme: "system" }));
    return raw ? JSON.parse(raw) : { theme: "system" };
  },
  preferencesFromSync: (payload: unknown) => payload,
}));

vi.mock("@/lib/preferences/personal-state-events", () => ({
  PERSONAL_STATE_APPLIED_EVENT: "lifeos:personal-state-applied",
}));

vi.mock("@/lib/storage/personal-state-client", () => ({
  hydratePersonalState: io.hydrate,
  queuePersonalStateSync: io.queue,
  flushPersonalState: io.flush,
  restoreGym: async () => undefined,
}));

import { useWorkspacePersonalStateSync } from "./use-workspace-personal-state-sync";

type Hydration = { payload: unknown; source: "local" | "cloud" | "cache"; changed: boolean; accept?: () => Promise<void> };
type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (error: Error) => void };

const TODOS_KEY = "lifeos.simple-todo.v1";
const APPLIED_EVENT = "lifeos:personal-state-applied";

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function settleMicrotasks() {
  for (let index = 0; index < 24; index++) await Promise.resolve();
}

function todos(id: string, text: string) {
  return { academic: {}, personal: [{ id, text, done: false }] };
}

function writeTodos(payload: unknown) {
  localStorage.setItem(TODOS_KEY, JSON.stringify(payload));
}

function readTodos() {
  return JSON.parse(localStorage.getItem(TODOS_KEY) ?? "{\"academic\":{},\"personal\":[]}");
}

function Probe() {
  useWorkspacePersonalStateSync();
  return null;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let onlineDescriptor: PropertyDescriptor | undefined;
let visibilityDescriptor: PropertyDescriptor | undefined;

async function mount() {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(createElement(Probe));
    await settleMicrotasks();
  });
}

async function unmount() {
  if (root) {
    const mounted = root;
    root = null;
    await act(async () => {
      mounted.unmount();
      await settleMicrotasks();
    });
  }
  host?.remove();
  host = null;
}

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", { configurable: true, value });
}

function setVisibility(value: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", { configurable: true, value });
}

function hydrationCalls(namespace: string) {
  return io.hydrate.mock.calls.filter(([candidate]) => candidate === namespace);
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.localStorage.clear();
  onlineDescriptor = Object.getOwnPropertyDescriptor(navigator, "onLine");
  visibilityDescriptor = Object.getOwnPropertyDescriptor(document, "visibilityState");
  setOnline(true);
  setVisibility("visible");
  io.hydrate.mockReset().mockImplementation(async (_namespace: string, payload: unknown): Promise<Hydration> => ({
    payload, source: "cloud", changed: false,
  }));
  io.queue.mockReset().mockResolvedValue(undefined);
  io.flush.mockReset().mockResolvedValue("cloud");
});

afterEach(async () => {
  await unmount();
  vi.useRealTimers();
  if (onlineDescriptor) Object.defineProperty(navigator, "onLine", onlineDescriptor);
  else Reflect.deleteProperty(navigator, "onLine");
  if (visibilityDescriptor) Object.defineProperty(document, "visibilityState", visibilityDescriptor);
  else Reflect.deleteProperty(document, "visibilityState");
  vi.unstubAllGlobals();
});

describe("workspace personal-state sync coordinator", () => {
  it("does not overlap pending hydration and retries only namespaces already settled on focus", async () => {
    const gates = new Map<string, Deferred<Hydration>>();
    const payloads = new Map<string, unknown>();
    io.hydrate.mockImplementation((namespace: string, payload: unknown) => {
      const gate = deferred<Hydration>();
      gates.set(namespace, gate);
      payloads.set(namespace, payload);
      return gate.promise;
    });

    await mount();
    expect(io.hydrate).toHaveBeenCalledTimes(6);

    const gym = gates.get("gym")!;
    await act(async () => {
      gym.resolve({ payload: payloads.get("gym"), source: "cloud", changed: false });
      await settleMicrotasks();
    });
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    await act(async () => { await settleMicrotasks(); });
    expect(io.hydrate).toHaveBeenCalledTimes(6);

    await act(async () => {
      for (const [namespace, gate] of gates) {
        if (namespace !== "gym") gate.resolve({ payload: payloads.get(namespace), source: "cloud", changed: false });
      }
      await settleMicrotasks();
    });
    expect(io.hydrate).toHaveBeenCalledTimes(7);
    expect(io.hydrate.mock.calls.map(([namespace]) => namespace)).toEqual([
      "gym", "academics", "preferences", "todos", "trackers", "upcoming", "gym",
    ]);
  });

  it("doesn't mistake defaults it just wrote for saved preferences", async () => {
    window.localStorage.removeItem("lifeos.preferences");
    await mount();
    expect(io.hydrate).toHaveBeenCalledWith("preferences", { theme: "system" }, false, expect.any(Function));
  });

  it("defers cache results while offline, ignores offline focus, and retries after reconnect", async () => {
    setOnline(false);
    io.hydrate.mockImplementation(async (_namespace: string, payload: unknown): Promise<Hydration> => ({
      payload, source: "cache", changed: false,
    }));

    await mount();
    expect(io.hydrate).toHaveBeenCalledTimes(6);
    window.dispatchEvent(new Event("focus"));
    await act(async () => { await settleMicrotasks(); });
    expect(io.hydrate).toHaveBeenCalledTimes(6);

    setOnline(true);
    window.dispatchEvent(new Event("online"));
    await act(async () => { await settleMicrotasks(); });
    expect(io.hydrate).toHaveBeenCalledTimes(12);
  });

  it("treats a successful remote check with a local payload source as satisfied hydration", async () => {
    const gates = new Map<string, Deferred<Hydration>>();
    const callbacks = new Map<string, () => void>();
    const payloads = new Map<string, unknown>();
    io.hydrate.mockImplementation((namespace: string, payload: unknown, _persisted: boolean, checked?: () => void) => {
      const gate = deferred<Hydration>();
      gates.set(namespace, gate);
      payloads.set(namespace, payload);
      callbacks.set(namespace, checked ?? (() => undefined));
      return gate.promise;
    });
    await mount();
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    await act(async () => {
      for (const [namespace, gate] of gates) {
        callbacks.get(namespace)?.();
        gate.resolve({ payload: payloads.get(namespace), source: "local", changed: false });
      }
      await settleMicrotasks();
    });
    expect(io.hydrate).toHaveBeenCalledTimes(6);
  });

  it("retries an initially failed namespace on the next foreground trigger", async () => {
    io.hydrate.mockImplementationOnce(() => Promise.reject(new Error("offline")));

    await mount();
    expect(io.hydrate).toHaveBeenCalledTimes(6);
    window.dispatchEvent(new Event("focus"));
    await act(async () => { await settleMicrotasks(); });
    expect(io.hydrate).toHaveBeenCalledTimes(12);
    expect(io.hydrate.mock.calls.map(([namespace]) => namespace)).toEqual([
      "gym", "academics", "preferences", "todos", "trackers", "upcoming",
      "gym", "academics", "preferences", "todos", "trackers", "upcoming",
    ]);
  });

  it("queues a reconnect received during initial hydration only after the initial pass settles", async () => {
    const gates: Deferred<Hydration>[] = [];
    let completedInitialHydrations = 0;
    const retryStartedAfter: number[] = [];
    let callCount = 0;
    io.hydrate.mockImplementation((_namespace: string, payload: unknown) => {
      callCount++;
      if (callCount <= 6) {
        const gate = deferred<Hydration>();
        gates.push(gate);
        return gate.promise.then(result => {
          completedInitialHydrations++;
          return result;
        });
      }
      retryStartedAfter.push(completedInitialHydrations);
      return Promise.resolve({ payload, source: "cloud", changed: false });
    });

    await mount();
    window.dispatchEvent(new Event("online"));
    await act(async () => { await settleMicrotasks(); });
    expect(io.hydrate).toHaveBeenCalledTimes(6);

    await act(async () => {
      for (let index = 0; index < gates.length; index++) {
        const payload = io.hydrate.mock.calls[index][1];
        gates[index].resolve({ payload, source: "cloud", changed: false });
      }
      await settleMicrotasks();
    });
    expect(io.hydrate).toHaveBeenCalledTimes(12);
    expect(retryStartedAfter).toEqual([6, 6, 6, 6, 6, 6]);
  });

  it("preserves a local edit made during initial hydration as a pending write", async () => {
    const initial = todos("local-old", "Before hydration");
    const latest = todos("local-new", "Edited while loading");
    const remote = todos("cloud", "Stale cloud copy");
    writeTodos(initial);
    const gate = deferred<Hydration>();
    let todoHydrations = 0;
    const order: string[] = [];
    io.hydrate.mockImplementation((namespace: string, payload: unknown) => {
      if (namespace === "todos" && ++todoHydrations === 1) return gate.promise;
      if (namespace === "todos") order.push("reconcile:todos");
      return Promise.resolve({ payload: namespace === "todos" ? latest : payload, source: "cloud", changed: false });
    });
    io.queue.mockImplementation(async (namespace: string) => { order.push(`queue:${namespace}`); });
    const applied = vi.fn();
    window.addEventListener(APPLIED_EVENT, applied);

    try {
      await mount();
      expect(hydrationCalls("todos")).toHaveLength(1);
      writeTodos(latest);
      await act(async () => {
        gate.resolve({ payload: remote, source: "cloud", changed: true });
        await settleMicrotasks();
      });

      expect(io.queue).toHaveBeenCalledWith("todos", latest, expect.objectContaining({ personal: expect.any(Array) }));
      expect(hydrationCalls("todos")).toHaveLength(2);
      expect(order.indexOf("queue:todos")).toBeGreaterThanOrEqual(0);
      expect(order.indexOf("reconcile:todos")).toBeGreaterThan(order.indexOf("queue:todos"));
      expect(readTodos()).toEqual(latest);
      expect(applied.mock.calls.some(([event]) => (event as CustomEvent).detail.namespace === "todos")).toBe(false);
    } finally {
      window.removeEventListener(APPLIED_EVENT, applied);
    }
  });

  it("rechecks concurrent local edits before applying a remote reconciliation", async () => {
    const initial = todos("local", "Original");
    const latest = todos("local-new", "Edited during reconnect");
    const remote = todos("cloud", "Remote update");
    writeTodos(initial);
    const gate = deferred<Hydration>();
    let todoHydrations = 0;
    io.hydrate.mockImplementation((namespace: string, payload: unknown) => {
      if (namespace === "todos" && ++todoHydrations === 2) return gate.promise;
      return Promise.resolve({ payload, source: "cloud", changed: false });
    });
    const applied = vi.fn();
    window.addEventListener(APPLIED_EVENT, applied);

    try {
      await mount();
      window.dispatchEvent(new Event("focus"));
      await act(async () => { await settleMicrotasks(); });
      expect(hydrationCalls("todos")).toHaveLength(2);

      writeTodos(latest);
      await act(async () => {
        gate.resolve({ payload: remote, source: "cloud", changed: true });
        await settleMicrotasks();
      });
      expect(io.queue).toHaveBeenCalledWith("todos", latest, expect.objectContaining({ personal: expect.any(Array) }));
      expect(readTodos()).toEqual(latest);
      expect(applied.mock.calls.some(([event]) => (event as CustomEvent).detail.namespace === "todos")).toBe(false);
    } finally {
      window.removeEventListener(APPLIED_EVENT, applied);
    }
  });

  it("accepts a cloud revision only when its payload was applied on this device", async () => {
    const remote = todos("cloud", "Remote update");
    const accept = vi.fn(async () => undefined);
    io.hydrate.mockImplementation(async (namespace: string, payload: unknown) => namespace === "todos"
      ? { payload: remote, source: "cloud", changed: true, accept }
      : { payload, source: "cloud", changed: false });
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("QuotaExceededError"); });
    try {
      await mount();
      window.dispatchEvent(new Event("focus"));
      await act(async () => { await settleMicrotasks(); });
      expect(hydrationCalls("todos")).toHaveLength(2);
      expect(accept).not.toHaveBeenCalled();
    } finally {
      full.mockRestore();
    }
    window.dispatchEvent(new Event("focus"));
    await act(async () => { await settleMicrotasks(); });
    expect(readTodos()).toEqual(remote);
    expect(accept).toHaveBeenCalledOnce();
  });

  it("serializes reconnect behind a pending local write and runs the local and remote intervals", async () => {
    vi.useFakeTimers();
    const latest = todos("local", "New task");
    const writeGate = deferred<void>();
    const order: string[] = [];
    io.hydrate.mockImplementation(async (namespace: string, payload: unknown): Promise<Hydration> => {
      order.push(`hydrate:${namespace}`);
      return { payload, source: "cloud", changed: false };
    });
    io.queue.mockImplementation(async (namespace: string) => {
      order.push(`queue:${namespace}`);
      if (namespace === "todos") await writeGate.promise;
    });
    io.flush.mockImplementation(async (namespace: string) => {
      order.push(`flush:${namespace}`);
      return "cloud";
    });

    await mount();
    expect(io.hydrate).toHaveBeenCalledTimes(6);
    expect(vi.getTimerCount()).toBe(2);
    writeTodos(latest);
    order.length = 0;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
      await settleMicrotasks();
    });
    expect(io.queue).toHaveBeenCalledWith("todos", latest, expect.objectContaining({ personal: expect.any(Array) }));
    window.dispatchEvent(new Event("online"));
    await act(async () => { await settleMicrotasks(); });
    expect(io.hydrate).toHaveBeenCalledTimes(6);

    await act(async () => {
      writeGate.resolve();
      await settleMicrotasks();
    });
    expect(order.indexOf("queue:todos")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("flush:todos")).toBeGreaterThan(order.indexOf("queue:todos"));
    expect(order.findIndex(entry => entry.startsWith("hydrate:"))).toBeGreaterThan(order.indexOf("flush:todos"));
    expect(io.hydrate).toHaveBeenCalledTimes(12);

    setVisibility("hidden");
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(io.hydrate).toHaveBeenCalledTimes(12);
    setVisibility("visible");
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(io.hydrate).toHaveBeenCalledTimes(18);
  });

  it("does not install intervals or apply late hydration after unmount", async () => {
    vi.useFakeTimers();
    const gate = deferred<Hydration>();
    io.hydrate.mockImplementation((namespace: string, payload: unknown) => (
      namespace === "todos" ? gate.promise : Promise.resolve({ payload, source: "cloud", changed: false })
    ));
    const applied = vi.fn();
    window.addEventListener(APPLIED_EVENT, applied);

    try {
      await mount();
      expect(io.hydrate).toHaveBeenCalledTimes(6);
      await unmount();
      gate.resolve({ payload: todos("cloud", "Late cloud data"), source: "cloud", changed: true });
      await act(async () => { await settleMicrotasks(); });
      window.dispatchEvent(new Event("online"));
      expect(vi.getTimerCount()).toBe(0);
      expect(io.hydrate).toHaveBeenCalledTimes(6);
      expect(applied).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(APPLIED_EVENT, applied);
    }
  });

  it("clears both scheduled intervals and ignores a remote result after unmount", async () => {
    vi.useFakeTimers();
    await mount();
    expect(vi.getTimerCount()).toBe(2);
    const gate = deferred<Hydration>();
    let todoHydrations = 0;
    io.hydrate.mockImplementation((namespace: string, payload: unknown) => {
      if (namespace === "todos" && ++todoHydrations === 2) return gate.promise;
      return Promise.resolve({ payload, source: "cloud", changed: false });
    });
    const applied = vi.fn();
    window.addEventListener(APPLIED_EVENT, applied);

    try {
      window.dispatchEvent(new Event("focus"));
      await act(async () => { await settleMicrotasks(); });
      expect(hydrationCalls("todos")).toHaveLength(2);
      await unmount();
      expect(vi.getTimerCount()).toBe(0);
      gate.resolve({ payload: todos("cloud", "Late result"), source: "cloud", changed: true });
      await act(async () => { await settleMicrotasks(); });
      expect(applied).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(APPLIED_EVENT, applied);
    }
  });
});

describe("personal state read failures", () => {
  const key = "lifeos.trackers.v1";
  const saved = { trackers: [{ id: "water" }], setupComplete: true, version: 2 };

  it.each([
    ["trackers", key, saved],
    ["todos", TODOS_KEY, todos("one", "Keep me")],
    ["upcoming", "lifeos.upcoming.v1", { followedSourceIds: ["campus"] }],
  ] as const)("does not upload lost or corrupt %s on scan or focus", async (namespace, storageKey, original) => {
    vi.useFakeTimers();
    localStorage.setItem(storageKey, JSON.stringify(original));
    await mount();
    for (const bad of ["{", "null", "{}", null]) {
      if (bad === null) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, bad);
      await vi.advanceTimersByTimeAsync(5000);
      window.dispatchEvent(new Event("focus"));
      await settleMicrotasks();
      expect(io.queue.mock.calls.filter(([name]) => name === namespace)).toEqual([]);
    }
  });

  it("accepts an explicit empty list after a failed read", async () => {
    vi.useFakeTimers();
    localStorage.setItem(key, JSON.stringify(saved));
    await mount();
    localStorage.setItem(key, "{");
    await vi.advanceTimersByTimeAsync(5000);
    const cleared = { ...saved, trackers: [] };
    localStorage.setItem(key, JSON.stringify(cleared));
    await vi.advanceTimersByTimeAsync(5000);
    expect(io.queue.mock.calls).toEqual([["trackers", cleared, saved]]);
  });

  it("never offers malformed bytes as a saved edit on startup", async () => {
    localStorage.setItem(key, "{");
    await mount();
    expect(hydrationCalls("trackers").some(call => call[2])).toBe(false);
    expect(hydrationCalls("todos")).toHaveLength(1);
  });

  it("does not send a fallback when storage disappears during hydration", async () => {
    const gate = deferred<Hydration>();
    io.hydrate.mockImplementation(async (name, payload) => name === "trackers"
      ? gate.promise : { payload, source: "cloud", changed: false });
    localStorage.setItem(key, JSON.stringify(saved));
    await mount();
    localStorage.removeItem(key);
    gate.resolve({ payload: saved, source: "cloud", changed: false });
    await settleMicrotasks();
    expect(io.queue).not.toHaveBeenCalled();
  });
});

it.each(["focus", "visibilitychange"])("runs one refresh for a foreground pair starting with %s", async (first) => {
  await mount();
  io.hydrate.mockClear();
  const focus = () => window.dispatchEvent(new Event("focus"));
  const visible = () => document.dispatchEvent(new Event("visibilitychange"));
  const pair = first === "focus" ? [focus, visible] : [visible, focus];
  for (const signal of pair) {
    signal();
    await act(async () => { await settleMicrotasks(); });
  }
  expect(io.hydrate).toHaveBeenCalledTimes(6);
  setVisibility("hidden");
  visible();
  focus();
  expect(io.hydrate).toHaveBeenCalledTimes(6);
  setVisibility("visible");
  visible();
  await act(async () => { await settleMicrotasks(); });
  expect(io.hydrate).toHaveBeenCalledTimes(12);
});

it("decodes a saved Gym once during startup sync", async () => {
  const raw = JSON.stringify({ version: 1, history: [], name: "one read" });
  localStorage.setItem("lifeos.gym.v1", raw);
  const parse = vi.spyOn(JSON, "parse");
  try {
    await mount();
    expect(parse.mock.calls.filter(([text]) => text === raw)).toHaveLength(1);
    expect(hydrationCalls("gym")[0][2]).toBe(true);
  } finally {
    parse.mockRestore();
  }
});
