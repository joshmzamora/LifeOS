"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { useEffect, useRef } from "react";
import { ACADEMIC_WORKSPACE_CHANGED_EVENT, loadAcademicWorkspace, type AcademicWorkspace } from "@/lib/academics/academic-workspace";
import { gymStateFromSnapshot, isGymState, loadGymState, saveGymState, type GymState } from "@/lib/gym/gym-model";
import { preferencesFromSync, preferencesToSync } from "@/lib/preferences/preferences";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/lib/preferences/personal-state-events";
import {
  flushPersonalState,
  hydratePersonalState,
  isPersonalStateUnsent,
  queuePersonalStateSync,
  restoreGym,
  type PersonalStateNamespace,
} from "@/lib/storage/personal-state-client";
import { onLeavingWorkspace } from "@/lib/storage/unsent-changes";

const STORAGE_KEYS: Record<PersonalStateNamespace, string> = {
  gym: "lifeos.gym.v1",
  academics: "lifeos.academics.v1",
  preferences: "lifeos.preferences",
  todos: "lifeos.simple-todo.v1",
  trackers: "lifeos.trackers.v1",
  upcoming: "lifeos.upcoming.v1",
};

const PERSONAL_STATE_NAMESPACES = Object.keys(STORAGE_KEYS) as PersonalStateNamespace[];
const LOCAL_CHANGE_SCAN_MS = 5_000;
const REMOTE_RECONCILE_MS = 60_000;

interface AppliedPersonalStateDetail {
  namespace: PersonalStateNamespace;
  payload: unknown;
}

// Read the same bytes we fingerprinted. A bad read must reach the per-namespace
// retry boundary, never turn into an intentional clear. Keep local fields intact.
function currentPayload(namespace: PersonalStateNamespace, raw: string | null): unknown {
  if (namespace === "gym") return loadGymState();
  if (raw !== null) {
    const value: unknown = JSON.parse(raw);
    const valid = namespace === "preferences"
      ? value && typeof value === "object" && !Array.isArray(value)
      : normalizedRemotePayload(namespace, value) !== null;
    if (!valid) throw new Error("Unreadable personal state: " + namespace);
    if (namespace !== "preferences" && namespace !== "academics") return value;
  }
  if (namespace === "academics") return loadAcademicWorkspace(profileLocalStorage());
  if (namespace === "todos") return { academic: {}, personal: [] };
  if (namespace === "trackers") return { trackers: [], setupComplete: false, version: 2 };
  if (namespace === "upcoming") return { followedSourceIds: [] };
  return preferencesToSync(profileLocalStorage());
}

// Validate and normalize the very same Gym snapshot. A year of sets can
// otherwise be parsed twice on every launch, focus and changed local scan.
function localSnapshot(namespace: PersonalStateNamespace, raw: string | null) {
  if (namespace === "gym" && raw !== null) {
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { /* The recovery path handles damaged storage. */ }
    if (isGymState(parsed)) return { persisted: true, payload: gymStateFromSnapshot(parsed) };
    return { persisted: false, payload: loadGymState() };
  }
  return { persisted: raw !== null, payload: currentPayload(namespace, raw) };
}

function hasPersistedLocalValue(namespace: PersonalStateNamespace): boolean {
  try {
    const raw = profileLocalStorage().getItem(STORAGE_KEYS[namespace]);
    if (raw === null) return false;
    // An unreadable Gym snapshot must not be treated as an authoritative new
    // default and pushed over the last valid workspace backup.
    if (namespace === "gym") {
      try { return isGymState(JSON.parse(raw)); } catch { return false; }
    }
    return true;
  } catch {
    return false;
  }
}

function normalizedRemotePayload(namespace: PersonalStateNamespace, payload: unknown): unknown | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  if (namespace === "gym") {
    const state = payload as Partial<GymState>;
    if (!isGymState(state)) return null;
    return payload as GymState;
  }
  if (namespace === "academics") {
    const state = payload as {
      version?: number;
      courses?: unknown;
      sections?: unknown;
      work?: unknown;
      syllabus?: unknown;
      grades?: unknown;
    };
    if ((state.version !== 1 && state.version !== 2) || !Array.isArray(state.courses) || !Array.isArray(state.work)) return null;
    return {
      version: 2,
      courses: state.courses as AcademicWorkspace["courses"],
      sections: Array.isArray(state.sections) ? state.sections as AcademicWorkspace["sections"] : [],
      work: state.work as AcademicWorkspace["work"],
      syllabus: Array.isArray(state.syllabus) ? state.syllabus as AcademicWorkspace["syllabus"] : [],
      grades: Array.isArray(state.grades) ? state.grades as AcademicWorkspace["grades"] : [],
    } satisfies AcademicWorkspace;
  }
  if (namespace === "todos") {
    const state = payload as { academic?: unknown; personal?: unknown };
    if (!state.academic || typeof state.academic !== "object" || Array.isArray(state.academic) || !Array.isArray(state.personal)) return null;
    const validItem = (item: unknown) => Boolean(
      item
      && typeof item === "object"
      && typeof (item as { id?: unknown }).id === "string"
      && typeof (item as { text?: unknown }).text === "string"
      && typeof (item as { done?: unknown }).done === "boolean",
    );
    if (!state.personal.every(validItem)) return null;
    if (!Object.values(state.academic).every((items) => Array.isArray(items) && items.every(validItem))) return null;
    return payload;
  }
  if (namespace === "trackers") {
    const state = payload as { trackers?: unknown; setupComplete?: unknown; version?: unknown };
    if (!Array.isArray(state.trackers) || typeof state.setupComplete !== "boolean" || state.version !== 2) return null;
    return payload;
  }
  if (namespace === "upcoming") {
    const state = payload as {
      followedSourceIds?: unknown;
      followedOrganizers?: unknown;
      feedbackByEventId?: unknown;
      smartAlertedEventIds?: unknown;
      remindedEventIds?: unknown;
      alertsEnabled?: unknown;
    };
    if (!Array.isArray(state.followedSourceIds) || !state.followedSourceIds.every((id) => typeof id === "string")) return null;
    const stringArray = (value: unknown): string[] => Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string")
      : [];
    const feedback = state.feedbackByEventId && typeof state.feedbackByEventId === "object" && !Array.isArray(state.feedbackByEventId)
      ? Object.fromEntries(Object.entries(state.feedbackByEventId).filter(([, value]) => value === "interested" || value === "not_interested"))
      : {};
    return {
      followedSourceIds: state.followedSourceIds,
      followedOrganizers: stringArray(state.followedOrganizers),
      feedbackByEventId: feedback,
      smartAlertedEventIds: stringArray(state.smartAlertedEventIds),
      remindedEventIds: stringArray(state.remindedEventIds),
      alertsEnabled: state.alertsEnabled === true,
    };
  }
  return preferencesFromSync(payload, profileLocalStorage());
}

function applyRemote(namespace: PersonalStateNamespace, payload: unknown): boolean {
  const normalized = normalizedRemotePayload(namespace, payload);
  if (!normalized) return false;
  try {
    if (namespace === "gym") {
      if (!saveGymState(normalized as GymState)) return false;
    } else {
      profileLocalStorage().setItem(STORAGE_KEYS[namespace], JSON.stringify(normalized));
    }
  } catch {
    return false;
  }

  if (namespace === "academics") {
    window.dispatchEvent(new CustomEvent(ACADEMIC_WORKSPACE_CHANGED_EVENT, { detail: normalized }));
  }
  if (namespace === "trackers") window.dispatchEvent(new Event("lifeos:tracker-updated"));
  if (namespace === "upcoming") window.dispatchEvent(new Event("lifeos:upcoming-updated"));
  window.dispatchEvent(new CustomEvent<AppliedPersonalStateDetail>(PERSONAL_STATE_APPLIED_EVENT, {
    detail: { namespace, payload: normalized },
  }));
  return true;
}

export function useWorkspacePersonalStateSync() {
  const fingerprints = useRef(new Map<PersonalStateNamespace, string>());
  const syncing = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let initializing = true;
    const deferred = new Set<PersonalStateNamespace>();
    const pendingInitial = new Set(PERSONAL_STATE_NAMESPACES);
    let reconcilePending = false;
    let localScanInterval = 0;
    let remoteReconcileInterval = 0;
    // The five-second scan only needs to normalize namespaces whose persisted
    // bytes changed. Capture the bytes before async queueing so a later edit
    // cannot be mistaken for the one just acknowledged.
    const scannedBytes = new Map<PersonalStateNamespace, string | null>();
    const readBytes = (namespace: PersonalStateNamespace) => profileLocalStorage().getItem(STORAGE_KEYS[namespace]);

    // Before anything reads the Gym in this browser. Without IndexedDB, nothing is uploaded either.
    const recoverGym = () => restoreGym().catch(() => undefined);

    const initialize = async () => {
      await recoverGym();
      await Promise.all(PERSONAL_STATE_NAMESPACES.map(async (namespace) => {
        if (cancelled) return;
        try {
          const beforeBytes = readBytes(namespace);
          // Loading preferences can write defaults, so look for a saved value first.
          const { persisted, payload: local } = localSnapshot(namespace, beforeBytes);
          let remoteChecked = false;
          const hydrated = await hydratePersonalState(namespace, local, persisted, () => { remoteChecked = true; });
          if (cancelled) return;
          // A foreground trigger while this namespace is hydrating is satisfied
          // by a successful cloud read; cache/offline results still need retry.
          if (!remoteChecked && hydrated.source !== "cloud") deferred.add(namespace);
          const afterBytes = readBytes(namespace);
          if (beforeBytes !== null && afterBytes === null) return;
          const after = beforeBytes === afterBytes ? local : currentPayload(namespace, afterBytes);
          const localFingerprint = JSON.stringify(local);
          const afterFingerprint = after === local ? localFingerprint : JSON.stringify(after);
          if (afterFingerprint !== localFingerprint) {
            // Any local edit made while hydration was pending must win over stale cloud data.
            await queuePersonalStateSync(namespace, after, local);
            if (cancelled) return;
            deferred.add(namespace);
            // The edit was durably queued during hydration. Re-enter the normal
            // reconciliation path after initialization so it flushes promptly
            // instead of waiting for the 60-second freshness poll.
            reconcilePending = true;
            fingerprints.current.set(namespace, afterFingerprint);
            scannedBytes.set(namespace, afterBytes);
            return;
          }
          const applied = hydrated.changed ? applyRemote(namespace, hydrated.payload) : true;
          fingerprints.current.set(namespace, applied && hydrated.payload !== local ? JSON.stringify(hydrated.payload) : localFingerprint);
          // Applying remote state dispatches synchronous events; a listener may
          // make a newer edit. Let the next scan inspect those bytes.
          if (!hydrated.changed) scannedBytes.set(namespace, afterBytes);
          if (hydrated.changed && applied) await hydrated.accept?.();
        } catch {
          // A storage/backend failure in one namespace must not disable syncing for the others.
          deferred.add(namespace);
        } finally {
          pendingInitial.delete(namespace);
        }
      }));
    };

    const runExclusive = async (work: () => Promise<void>) => {
      if (cancelled || syncing.current) return;
      syncing.current = true;
      try {
        await work();
      } finally {
        syncing.current = false;
        if (reconcilePending && !cancelled) {
          reconcilePending = false;
          void reconcileRemote();
        }
      }
    };

    const pushLocalChanges = () => runExclusive(async () => {
      if (document.visibilityState === "hidden") return;
      await Promise.all(PERSONAL_STATE_NAMESPACES.map(async (namespace) => {
        if (cancelled) return;
        try {
          const raw = readBytes(namespace);
          if (scannedBytes.has(namespace) && scannedBytes.get(namespace) === raw) return;
          // Defaults standing in for a lost Gym are not an edit.
          if (raw === null) {
            if (namespace === "gym") await recoverGym();
            return;
          }
          const { payload, persisted } = localSnapshot(namespace, raw);
          if (!persisted) return await recoverGym();
          const nextFingerprint = JSON.stringify(payload);
          const previous = fingerprints.current.get(namespace);
          if (previous === undefined) {
            fingerprints.current.set(namespace, nextFingerprint);
            scannedBytes.set(namespace, raw);
            return;
          }
          if (previous === nextFingerprint) {
            scannedBytes.set(namespace, raw);
            return;
          }

          await queuePersonalStateSync(namespace, payload, namespace === "gym" ? undefined : JSON.parse(previous));
          fingerprints.current.set(namespace, nextFingerprint);
          scannedBytes.set(namespace, raw);
          if (navigator.onLine !== false) await flushPersonalState(namespace);
        } catch {
          // The queued IndexedDB state is retried on the next focus/online reconciliation.
        }
      }));
    });

    const reconcileRemote = (force = false, namespaces = PERSONAL_STATE_NAMESPACES) => {
      if (cancelled) return;
      if (initializing) {
        // A focus/visibility signal is covered by pending hydration, but a
        // namespace already settled needs a new read. Reconnect always retries.
        for (const namespace of PERSONAL_STATE_NAMESPACES) {
          if (force || !pendingInitial.has(namespace)) deferred.add(namespace);
        }
        reconcilePending = true;
        return;
      }
      if (syncing.current) {
        reconcilePending = true;
        return;
      }
      return runExclusive(async () => {
      if (navigator.onLine === false) return;
      if (namespaces.includes("gym")) await recoverGym();
      await Promise.all(namespaces.map(async (namespace) => {
        if (cancelled) return;
        try {
          // A remote reconciliation can change the fingerprint independently of
          // the last local scan. Revalidate bytes on the next local scan.
          scannedBytes.delete(namespace);
          const raw = readBytes(namespace);
          const { persisted, payload } = localSnapshot(namespace, raw);
          const nextFingerprint = JSON.stringify(payload);
          const previous = fingerprints.current.get(namespace);
          if (persisted && previous !== undefined && previous !== nextFingerprint) {
            await queuePersonalStateSync(namespace, payload, namespace === "gym" ? undefined : JSON.parse(previous));
            fingerprints.current.set(namespace, nextFingerprint);
            await flushPersonalState(namespace);
            return;
          }

          const hydrated = await hydratePersonalState(
            namespace,
            payload,
            persisted,
          );
          if (cancelled) return;
          if (hydrated.changed) {
            const latestBytes = readBytes(namespace);
            if (persisted && latestBytes === null) return;
            const latest = raw === latestBytes ? payload : currentPayload(namespace, latestBytes);
            const latestFingerprint = latest === payload ? nextFingerprint : JSON.stringify(latest);
            if (latestFingerprint !== nextFingerprint) {
              await queuePersonalStateSync(namespace, latest, payload);
              fingerprints.current.set(namespace, latestFingerprint);
              return;
            }
            const applied = applyRemote(namespace, hydrated.payload);
            fingerprints.current.set(namespace, applied ? JSON.stringify(hydrated.payload) : nextFingerprint);
            if (applied) await hydrated.accept?.();
          } else if (previous === undefined) {
            fingerprints.current.set(namespace, nextFingerprint);
          }
        } catch {
          // Retry this namespace on the next scheduled/focus/online sync.
        }
      }));
      });
    };

    const idle = async () => {
      while (!cancelled && (initializing || syncing.current)) await new Promise((resolve) => setTimeout(resolve, 50));
    };
    const stopSending = onLeavingWorkspace(async () => {
      // Queue the newest edits first, also without a connection, then compare with the workspace.
      await idle();
      await pushLocalChanges();
      await idle();
      await reconcileRemote();
      await idle();
      const unsent = await Promise.all(PERSONAL_STATE_NAMESPACES.map((namespace) => isPersonalStateUnsent(namespace, hasPersistedLocalValue(namespace))));
      return !cancelled && !unsent.some(Boolean);
    });

    void initialize().then(() => {
      if (cancelled) return;
      initializing = false;
      if (reconcilePending) {
        reconcilePending = false;
        if (deferred.size) void reconcileRemote(false, [...deferred]);
      }
      localScanInterval = window.setInterval(() => void pushLocalChanges(), LOCAL_CHANGE_SCAN_MS);
      remoteReconcileInterval = window.setInterval(() => {
        if (document.visibilityState === "visible") void reconcileRemote();
      }, REMOTE_RECONCILE_MS);
    });

    // One return commonly fires both events. Run immediately on the first and
    // absorb only its counterpart, never an online event or a new foreground trip.
    let lastResume: { type: string; at: number } | undefined;
    const onResume = (event: Event) => {
      if (document.visibilityState !== "visible") {
        lastResume = undefined;
        return;
      }
      const now = performance.now();
      if (lastResume && lastResume.type !== event.type && now - lastResume.at < 250) {
        lastResume = undefined;
        return;
      }
      lastResume = { type: event.type, at: now };
      void reconcileRemote();
    };
    const onOnline = () => void reconcileRemote(true);
    window.addEventListener("focus", onResume);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onResume);

    return () => {
      cancelled = true;
      stopSending();
      if (localScanInterval) window.clearInterval(localScanInterval);
      if (remoteReconcileInterval) window.clearInterval(remoteReconcileInterval);
      window.removeEventListener("focus", onResume);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, []);

}
