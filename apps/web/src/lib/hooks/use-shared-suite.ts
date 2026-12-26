"use client";

/**
 * Live shared suite (chores board + XP ledger) with an optimistic local
 * queue, a profile-scoped snapshot cache, WebSocket updates and 60-second
 * reconciliation — the same invariants as use-shared-todos. Browser
 * storage resolves lazily so server prerendering never touches it. The
 * signed-in profile is fixed for the mounted app (profile switches
 * reload), so the hook keeps one scope for its whole lifetime.
 */
import { profileLocalStorage, profileStorageEventKey } from "@/lib/storage/profile-storage";
import { createContext, createElement, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  SUITE_PROFILE_HEADER,
  SUITE_QUEUE_STORAGE_KEY,
  suiteQueueIsVolatile,
  SUITE_WORKSPACE,
  emptySuiteSnapshot,
  parseSuiteOperation,
  parseSuiteSnapshot,
  retainedChores,
  SHARED_CHORE_LIMIT,
  projectSuite,
  readSuiteQueue,
  sameSuiteSnapshot,
  writeSuiteQueue,
  parseChoreTitle,
  type SharedChore,
  type SuiteOperation,
  type SuiteOperationDraft,
  type SuiteSnapshot,
  type SuiteState,
  type XpEvent,
} from "@/lib/storage/shared-suite";
import { countUse } from "@/lib/stats/count";
import { connectSharedSuite } from "@/lib/storage/shared-suite-live";
import { getWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";
import { onLeavingWorkspace } from "@/lib/storage/unsent-changes";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { generateInstances, isSuitePersonId, suitePeriodWindow } from "@/lib/suite/suite-model";

const LOAD_FAILED = "Chores couldn’t load. Check your connection.";
const SAVE_FAILED = "Not saved yet · Keep Pod open and retry";
const CACHE_KEY = "lifeos.shared-suite.snapshot.v1";

interface SuiteScope {
  workspaceId: string;
  profileId: string;
  active: boolean;
}

function activeSuiteScope(storage: Storage): SuiteScope {
  const profileId = resolvePersonalProfile(storage)?.id ?? "none";
  return { workspaceId: getWorkspaceId(), profileId, active: isSuitePersonId(profileId) };
}

function readCache(storage: Storage): SuiteSnapshot | null {
  try {
    return parseSuiteSnapshot(JSON.parse(storage.getItem(CACHE_KEY) ?? "null"));
  } catch {
    return null;
  }
}

function writeCache(storage: Storage, snapshot: SuiteSnapshot): void {
  try { storage.setItem(CACHE_KEY, JSON.stringify(snapshot)); } catch { /* Optional cache. */ }
}

/**
 * A copy saved weeks ago has no chores for this week. The Worker makes the same ones, with the same
 * IDs, from the calendar, so they can be shown and checked off until it answers.
 */
function withCurrentPeriods(snapshot: SuiteSnapshot, now: Date): SuiteSnapshot["instances"] {
  if (!snapshot.instances.length) return snapshot.instances;
  const { weekMondays, monthKeys } = suitePeriodWindow(now);
  const saved = new Set(snapshot.instances.map(({ id }) => id));
  const missing = generateInstances(weekMondays, monthKeys, snapshot.epochMonday).filter(({ id }) => !saved.has(id));
  return missing.length ? [...snapshot.instances, ...missing] : snapshot.instances;
}

export interface SharedSuite {
  snapshot: SuiteSnapshot;
  status: string;
  issue?: "load" | "storage";
  ready: boolean;
  /** Current time to the minute, so weeks and ages advance even when the snapshot doesn't change. */
  now: Date;
  mutate(op: SuiteOperationDraft): SuiteOperation;
  /** Added chores as the Worker last gave them, with nothing left to send. Null until then and while it can't be reached. */
  confirmedChores: SharedChore[] | null;
  copyChore(draft: Extract<SuiteOperationDraft, { kind: "save-chore" }>): Promise<void>;
  completeInstance(instanceId: string, actor: XpEvent["actor"]): void;
  uncompleteInstance(instanceId: string, actor: XpEvent["actor"]): void;
  reassignInstance(instanceId: string, assignee: XpEvent["actor"]): void;
  postXp(event: Omit<XpEvent, "at"> & { at?: string }): void;
  renamePet(name: string): void;
  retry(): Promise<void>;
}

const SharedSuiteContext = createContext<SharedSuite | null>(null);

/**
 * One live suite connection for the whole app. The orca bar and the Chores
 * board read the same snapshot, so a completion animates both at once.
 */
export function SharedSuiteProvider({ children }: { children: ReactNode }) {
  return createElement(SharedSuiteContext.Provider, { value: useSharedSuite() }, children);
}

export function useSuite(): SharedSuite {
  const suite = useContext(SharedSuiteContext);
  if (!suite) throw new Error("useSuite() needs a SharedSuiteProvider above it.");
  return suite;
}

export function useSharedSuite(): SharedSuite {
  const storageRef = useRef<Storage | null>(null);
  const scopeRef = useRef<SuiteScope | null>(null);
  const getStorage = useCallback(() => {
    storageRef.current ??= profileLocalStorage();
    return storageRef.current;
  }, []);
  const getScope = useCallback(() => {
    scopeRef.current ??= activeSuiteScope(getStorage());
    return scopeRef.current;
  }, [getStorage]);
  const base = useRef<SuiteSnapshot>(emptySuiteSnapshot());
  const rendered = useRef<SuiteSnapshot>(base.current);
  /** The Worker has answered since launch, so its periods are the right ones even if this clock is wrong. */
  const answered = useRef(false);
  /** How often this app's own requests were answered. */
  const answers = useRef(0);
  const syncing = useRef<Promise<void> | null>(null);
  const alive = useRef(true);
  const live = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const [snapshot, setSnapshot] = useState<SuiteSnapshot>(base.current);
  const [status, setStatus] = useState("Connecting…");
  const [ready, setReady] = useState(false);
  const [confirmedChores, setConfirmedChores] = useState<SharedChore[] | null>(null);
  const [now, setNow] = useState(() => new Date());
  const tick = useCallback(() => {
    setNow((shown) => Math.floor(shown.getTime() / 60_000) === Math.floor(Date.now() / 60_000) ? shown : new Date());
  }, []);

  const redraw = useCallback(() => {
    if (!alive.current) return;
    const storage = getStorage();
    const state = readSuiteQueue(storage).reduce<SuiteState>(
      // A phone goes by its own clock, even after that was set back, so what it shows holds still until the server answers.
      (current, op) => projectSuite(current, op, new Date(Math.max(op.at ?? 0, Date.now())).toISOString()),
      { instances: answered.current ? base.current.instances : withCurrentPeriods(base.current, new Date()), xpEvents: base.current.xpEvents, pet: base.current.pet, chores: base.current.chores, plans: base.current.plans, meetups: base.current.meetups },
    );
    const next: SuiteSnapshot = { ...base.current, ...state };
    if (!sameSuiteSnapshot(rendered.current, next)) {
      rendered.current = next;
      setSnapshot(next);
      setNow(new Date());
    }
  }, [getStorage]);

  const confirm = useCallback(() => {
    if (!alive.current || readSuiteQueue(getStorage()).length) return;
    const chores = base.current.chores ?? [];
    setConfirmedChores((current) => JSON.stringify(current) === JSON.stringify(chores) ? current : chores);
  }, [getStorage]);

  const sync = useCallback(async () => {
    if (syncing.current) return syncing.current;
    if (!alive.current) return;
    const run = (async () => {
      const storage = getStorage();
      const scope = getScope();
      if (!scope.active) {
        if (alive.current) { setReady(true); setStatus("Suite unavailable for this profile."); }
        return;
      }
      try {
        for (;;) {
          const queue = readSuiteQueue(storage);
          const op = queue[0];
          const response = await fetch("/api/shared-suite", {
            method: op ? "POST" : "GET",
            cache: "no-store",
            signal: AbortSignal.timeout(8000),
            headers: {
              [WORKSPACE_HEADER]: scope.workspaceId,
              [SUITE_PROFILE_HEADER]: scope.profileId,
              "content-type": "application/json",
            },
            ...(op ? { body: JSON.stringify(op) } : {}),
          });
          if (!response.ok) throw new Error(`Sync failed (${response.status}).`);
          const incoming = parseSuiteSnapshot(await response.json());
          if (!incoming) throw new Error("Invalid suite response.");
          if (incoming.revision >= base.current.revision) base.current = incoming;
          answered.current = true;
          answers.current += 1;
          if (op) writeSuiteQueue(storage, readSuiteQueue(storage).filter((entry) => entry.id !== op.id));
          writeCache(storage, base.current);
          if (alive.current) setReady(true);
          redraw();
          // Announce saves only. Announcing reads makes two open tabs refresh each other forever.
          if (op) channel.current?.postMessage("changed");
          else if (!readSuiteQueue(storage).length) break;
        }
        if (alive.current) setStatus(readSuiteQueue(storage).length ? "Saving…" : "All changes saved");
        confirm();
      } catch {
        if (alive.current) {
          setConfirmedChores(null);
          setStatus(suiteQueueIsVolatile(storage) ? SAVE_FAILED
            : readSuiteQueue(storage).length ? "Saved on this device · Waiting to sync"
            : base.current.revision ? "Offline · Showing saved suite" : LOAD_FAILED);
        }
      } finally {
        syncing.current = null;
      }
    })();
    syncing.current = run;
    return run;
  }, [confirm, getScope, getStorage, redraw]);

  const mutate = useCallback<SharedSuite["mutate"]>((draft) => {
    const storage = getStorage();
    const op = parseSuiteOperation({ ...draft, id: draft.id ?? crypto.randomUUID(), at: Date.now() });
    if (!op) throw new Error("That suite change could not be saved.");
    const pending = readSuiteQueue(storage);
    const duplicate = pending.find(entry => entry.id === op.id);
    if (duplicate) return duplicate;
    const queue = [...pending, op];
    writeSuiteQueue(storage, queue);
    redraw();
    setStatus("Saving…");
    void sync();
    if (op.kind === "complete-instance" || op.kind === "complete-chore") countUse("chore-done");
    if (op.kind === "join-plan") countUse("event-join");
    return op;
  }, [getStorage, redraw, sync]);

  // Sharing moves a task between two stores. Only an acknowledged copy can replace the original.
  const copyChore = useCallback<SharedSuite["copyChore"]>(async (draft) => {
    const chores = rendered.current.chores ?? [];
    const title = parseChoreTitle(draft.title);
    const shown = chores.find((item) => item.id === draft.choreId);
    if (!shown && retainedChores(chores, Date.now()).length >= SHARED_CHORE_LIMIT) {
      throw new Error("The shared list is full. Your original chore is still here.");
    }
    // Sharing again finishes the move. It must not reset the person or repeat a roommate chose since.
    if (!shown) mutate(draft);
    else if (shown.title !== title) mutate({ ...draft, changed: ["title"] });
    const before = answers.current;
    await sync();
    const waiting = readSuiteQueue(getStorage()).some((item) => item.kind === "save-chore" && item.choreId === draft.choreId);
    if (!alive.current || waiting || answers.current === before) {
      throw new Error("Sharing is pending. Your original is safe. It moves when you’re connected.");
    }
    const copy = base.current.chores?.find((item) => item.id === draft.choreId);
    if (copy?.title !== title) {
      throw new Error("Couldn’t confirm the shared copy. Your original chore is still here.");
    }
  }, [getStorage, mutate, sync]);

  const completeInstance = useCallback<SharedSuite["completeInstance"]>((instanceId, actor) => {
    const instance = rendered.current.instances.find(item => item.id === instanceId);
    if (instance?.completedAt) return;
    mutate({ kind: "complete-instance", instanceId, actor });
  }, [mutate]);
  const uncompleteInstance = useCallback<SharedSuite["uncompleteInstance"]>((instanceId, actor) => {
    const completedAt = rendered.current.instances.find((instance) => instance.id === instanceId)?.completedAt;
    if (!completedAt) return;
    mutate({ kind: "uncomplete-instance", instanceId, actor, completedAt });
  }, [mutate]);
  const reassignInstance = useCallback<SharedSuite["reassignInstance"]>((instanceId, assignee) => {
    mutate({ kind: "reassign-instance", instanceId, assignee });
  }, [mutate]);
  const postXp = useCallback<SharedSuite["postXp"]>((event) => {
    mutate({ kind: "post-xp", event, id: `post-xp:${event.id}` });
  }, [mutate]);

  const renamePet = useCallback<SharedSuite["renamePet"]>((name) => {
    mutate({ kind: "rename-pet", name });
  }, [mutate]);

  useEffect(() => {
    alive.current = true;
    const storage = getStorage();
    const scope = getScope();
    if (!scope.active) {
      setReady(true);
      setStatus("Suite unavailable for this profile.");
      return () => { alive.current = false; };
    }
    // Restore the local board before starting either transport.
    const cached = readCache(storage);
    if (cached && cached.revision >= base.current.revision) base.current = cached;
    redraw();
    if (cached) setReady(true);
    const stopLive = connectSharedSuite((incoming) => {
      if (incoming.revision < base.current.revision) return;
      base.current = incoming;
      answered.current = true;
      writeCache(storage, incoming);
      setReady(true);
      redraw();
      setStatus(readSuiteQueue(storage).length ? "Saving…" : "All changes saved");
      confirm();
    }, (connected) => { live.current = connected; }, scope.workspaceId, scope.profileId);

    void sync();
    if (typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel(`lifeos-suite:${SUITE_WORKSPACE}`);
      channel.current.onmessage = () => { void sync(); };
    }
    let lastPollAt = Date.now();
    const resume = () => {
      if (document.visibilityState !== "visible") return;
      lastPollAt = Date.now();
      tick();
      redraw();
      void sync();
    };
    const onStorage = (event: StorageEvent) => {
      if (profileStorageEventKey(event.key) === SUITE_QUEUE_STORAGE_KEY) resume();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      tick();
      if (navigator.onLine === false) return;
      if (!live.current || readSuiteQueue(storage).length || Date.now() - lastPollAt >= 60_000) resume();
    }, 2000);
    window.addEventListener("online", resume);
    window.addEventListener("focus", resume);
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", resume);
    return () => {
      alive.current = false;
      stopLive();
      clearInterval(timer);
      window.removeEventListener("online", resume);
      window.removeEventListener("focus", resume);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", resume);
      channel.current?.close();
      channel.current = null;
    };
  }, [confirm, getScope, getStorage, redraw, sync, tick]);

  useEffect(() => onLeavingWorkspace(async () => {
    if (readSuiteQueue(getStorage()).length) await sync();
    return !readSuiteQueue(getStorage()).length;
  }), [getStorage, sync]);

  const issue = status === LOAD_FAILED ? "load" : status === SAVE_FAILED ? "storage" : undefined;
  return { snapshot, status, issue, ready, now, mutate, confirmedChores, copyChore, completeInstance, uncompleteInstance, reassignInstance, postXp, renamePet, retry: sync };
}
