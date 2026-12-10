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
  parseSuiteOperation,
  readSuiteQueue,
  writeSuiteQueue,
  type SuiteOperation,
  type XpEvent,
} from "@/lib/storage/shared-suite";
import { isSuitePersonId } from "@/lib/suite/suite-model";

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
