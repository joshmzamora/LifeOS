/**
 * Queue-first XP posting for non-suite surfaces (gym finishes). The op is
 * persisted to the same profile-scoped suite queue the live hook drains,
 * then flushed immediately; the hook's 60-second reconcile is the safety
 * net when the flush cannot reach the server. The server dedupes by op
 * id and XP event id, so concurrent flushers cannot double-pay.
 */
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { getWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";
import {
  SUITE_PROFILE_HEADER,
  SUITE_WORKSPACE,
  emptySuiteSnapshot,
  parseSuiteOperation,
  parseSuiteSnapshot,
  projectSuite,
  readSuiteQueue,
  writeSuiteQueue,
  type SuiteOperation,
  type SuiteSnapshot,
  type SuiteState,
  type XpEvent,
} from "@/lib/storage/shared-suite";
import { gymXpForWorkout, type GymXpResult } from "@/lib/suite/gamification";
import { isSuitePersonId } from "@/lib/suite/suite-model";
import type { GymWorkoutLog } from "@/lib/gym/gym-model";

/** The snapshot cache owned by lib/hooks/use-shared-suite.ts. */
const SNAPSHOT_CACHE_KEY = "lifeos.shared-suite.snapshot.v1";

/** Newest response this device could not store, kept while the app stays open. */
const unstoredSuites = new WeakMap<Storage, SuiteSnapshot>();

function cachedSuite(storage: Storage): SuiteSnapshot | null {
  const unstored = unstoredSuites.get(storage) ?? null;
  try {
    const stored = parseSuiteSnapshot(JSON.parse(storage.getItem(SNAPSHOT_CACHE_KEY) ?? "null"));
    return unstored && unstored.revision > (stored?.revision ?? -1) ? unstored : stored;
  } catch { return unstored; }
}

/** Cache the ledger before its operation leaves the queue, so an undo tapped
 * right after a finish always finds the award in one or the other. */
async function cacheResponse(storage: Storage, response: Response): Promise<void> {
  const incoming = parseSuiteSnapshot(await response.json().catch(() => null));
  if (!incoming || incoming.revision < (cachedSuite(storage)?.revision ?? 0)) return;
  try {
    storage.setItem(SNAPSHOT_CACHE_KEY, JSON.stringify(incoming));
    unstoredSuites.delete(storage);
  } catch { unstoredSuites.set(storage, incoming); }
}

export function suiteXpOperation(
  event: Omit<XpEvent, "at"> & { at?: string },
): SuiteOperation | null {
  return parseSuiteOperation({
    id: `post-xp:${event.id}`,
    kind: "post-xp",
    event,
    at: Date.now(),
  });
}

export async function flushSuiteQueue(
  storage: Storage,
  workspaceId: string,
  profileId: string,
): Promise<boolean> {
  for (;;) {
    const next = readSuiteQueue(storage)[0];
    if (!next) return true;
    try {
      const response = await fetch("/api/shared-suite", {
        method: "POST",
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
        headers: {
          [WORKSPACE_HEADER]: workspaceId,
          [SUITE_PROFILE_HEADER]: profileId,
          "content-type": "application/json",
        },
        body: JSON.stringify(next),
      });
      if (!response.ok) return false;
      await cacheResponse(storage, response);
    } catch {
      return false;
    }
    writeSuiteQueue(storage, readSuiteQueue(storage).filter((entry) => entry.id !== next.id));
  }
}

export async function postSuiteXpEvent(
  event: Omit<XpEvent, "at"> & { at?: string },
): Promise<boolean> {
  const op = suiteXpOperation(event);
  if (!op) return false;
  let storage: Storage;
  let profileId: string;
  let workspaceId: string;
  try {
    storage = profileLocalStorage();
    profileId = resolvePersonalProfile(storage)?.id ?? "none";
    workspaceId = getWorkspaceId();
  } catch {
    return false;
  }
  if (!isSuitePersonId(profileId)) return false;
  try {
    writeSuiteQueue(storage, [...readSuiteQueue(storage).filter((entry) => entry.id !== op.id), op]);
  } catch { /* The flush below still attempts delivery this session. */ }
  const flushed = await flushSuiteQueue(storage, workspaceId, profileId);
  if (flushed) {
    try {
      const channel = new BroadcastChannel(`lifeos-suite:${SUITE_WORKSPACE}`);
      channel.postMessage("changed");
      channel.close();
    } catch { /* Other tabs reconcile within a minute regardless. */ }
  }
  return flushed;
}

/**
 * Post the XP change for one workout. The ledger decides what to take back or
 * give again: recomputing an old award goes wrong once later sessions, edits
 * or unit switches changed the history, and workouts logged before suite XP
 * or recovered from a conflict never earned any. Every ID is single-use on
 * the server, so a repeated finish, undo, delete or restore gets a numbered one.
 * Returns the award to show, or null when nothing changes.
 */
export function postGymXp(
  log: GymWorkoutLog,
  history: GymWorkoutLog[],
  mode: "forward" | "reversal" | "restore",
): GymXpResult | null {
  let storage: Storage;
  let actor: string | null;
  try {
    storage = profileLocalStorage();
    actor = resolvePersonalProfile(storage)?.id ?? null;
  } catch { return null; }
  if (!isSuitePersonId(actor)) return null;

  const cached = cachedSuite(storage);
  const { xpEvents } = readSuiteQueue(storage).reduce<SuiteState>(
    (state, op) => projectSuite(state, op, new Date().toISOString()), cached ?? emptySuiteSnapshot());
  const events = xpEvents.filter((event) => event.refId === log.id && (event.kind === "gym" || event.kind === "gym-reversal"));
  const paid = events.reduce((sum, event) => sum + event.xp, 0);
  const award = events.filter((event) => event.kind === "gym").at(-1);
  if (mode === "reversal" ? events.length > 0 && paid <= 0 : paid > 0) return null;
  if (mode !== "forward" && cached && !award) return null;

  const computed = gymXpForWorkout(log, history.filter((entry) => entry.id !== log.id && entry.endedAt < log.endedAt));
  const result = mode === "forward" || !award ? computed
    : { ...computed, xp: mode === "reversal" ? paid : award.xp, pr: award.pr === true };
  const id = mode === "forward" ? `xp:gym:${log.id}` : mode === "restore" ? `xp:gym-restore:${log.id}` : `xp:gym-reversal:${log.id}`;
  void postSuiteXpEvent({
    id: events.some((event) => event.id === id) ? `${id}:${events.length}` : id,
    actor,
    kind: mode === "reversal" ? "gym-reversal" : "gym",
    refId: log.id,
    xp: mode === "reversal" ? -result.xp : result.xp,
    ...((mode !== "forward" && award ? award.rcw : log.name.startsWith("West")) ? { rcw: true } : {}),
    ...(result.pr ? { pr: true } : {}),
  });
  return result;
}
