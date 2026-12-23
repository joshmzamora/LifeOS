"use client";

/** Campus and Dallas load apart, so a slow one never holds back the other. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DALLAS_EVENTS_CACHE, UPCOMING_FULL_CACHE, fetchClientViewSnapshot, isCompleteUpcomingFeed, isUsableUpcomingFeed, readClientViewSnapshot, type UpcomingFeed } from "@/lib/integrations/utd/client-view-cache";
import { dedupeUpcomingEvents } from "@/lib/integrations/utd/upcoming-radar";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { getWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";

/** Events an assistant saved to this profile's workspace. Optional: nothing waits for them. */
async function loadSavedByAssistant(): Promise<UtdEventCandidate[]> {
  const response = await fetch("/api/upcoming/events", { headers: { [WORKSPACE_HEADER]: getWorkspaceId() }, cache: "no-store" });
  const body = response.ok ? await response.json() as UpcomingFeed : {};
  return Array.isArray(body.events) ? body.events : [];
}

const FEEDS = [UPCOMING_FULL_CACHE, DALLAS_EVENTS_CACHE];
const REFRESH_MS = 5 * 60_000;
/** After a list that failed or came in part. */
const RETRY_MS = 30_000;
const PATIENCE_MS = 3_000;

function savedEvents(cache: (typeof FEEDS)[number]): UtdEventCandidate[] | null {
  const feed = readClientViewSnapshot<UpcomingFeed>(cache.key, cache.maxAgeMs);
  return isUsableUpcomingFeed(feed) ? feed.events : null;
}

/** The newest list of one feed. Half a list never replaces a saved whole one. */
async function loadFeed(cache: (typeof FEEDS)[number], force: boolean): Promise<{ events: UtdEventCandidate[]; complete: boolean }> {
  const feed = await fetchClientViewSnapshot<UpcomingFeed>(cache.key, cache.url, { force, maxAgeMs: REFRESH_MS, shouldCache: isCompleteUpcomingFeed });
  if (!isUsableUpcomingFeed(feed)) throw new Error("Events are unavailable");
  const saved = feed.incomplete ? savedEvents(cache) : null;
  return { events: saved && saved.length > feed.events.length ? saved : feed.events, complete: !feed.incomplete };
}

export async function loadAllEvents(force = false): Promise<UtdEventCandidate[]> {
  const results = await Promise.allSettled(FEEDS.map((cache) => loadFeed(cache, force)));
  if (results.every(({ status }) => status === "rejected")) throw new Error("Events are unavailable");
  return dedupeUpcomingEvents(results.flatMap((result) => result.status === "fulfilled" ? result.value.events : []));
}

export function useEvents() {
  const [lists, setLists] = useState<Array<UtdEventCandidate[] | null>>(() => FEEDS.map(savedEvents));
  const [problem, setProblem] = useState<boolean[]>(() => FEEDS.map(() => false));
  const [waiting, setWaiting] = useState(true);
  const [extra, setExtra] = useState<UtdEventCandidate[]>([]);
  /** The first card must not change under a finger: wait a moment for both lists before showing one. */
  const [patient, setPatient] = useState(() => !lists.some(list => list?.length));
  /** Loads in a row that failed or came in part. */
  const [tries, setTries] = useState(0);
  const loadedAt = useRef(0);

  const load = useCallback(async (force = false) => {
    loadedAt.current = Date.now();
    void loadSavedByAssistant().then((events) => setExtra((old) => old.length || events.length ? events : old), () => undefined);
    const whole = await Promise.all(FEEDS.map(async (cache, index) => {
      const put = <T,>(list: T[], value: T) => list.map((old, at) => at === index ? value : old);
      try {
        const { events, complete } = await loadFeed(cache, force);
        setLists((old) => put(old, events as UtdEventCandidate[] | null));
        setProblem((old) => put(old, !complete));
        return complete;
      } catch {
        setProblem((old) => put(old, true));
        return false;
      }
    }));
    setWaiting(false);
    setTries((count) => whole.includes(false) ? count + 1 : 0);
  }, []);

  useEffect(() => {
    // Coming back to the tab or the app refreshes a list older than five minutes.
    const loadIfOld = () => { if (document.visibilityState !== "hidden" && Date.now() - loadedAt.current > REFRESH_MS) void load(); };
    const timer = window.setTimeout(loadIfOld, 0);
    const patience = window.setTimeout(() => setPatient(false), PATIENCE_MS);
    document.addEventListener("visibilitychange", loadIfOld);
    return () => { window.clearTimeout(timer); window.clearTimeout(patience); document.removeEventListener("visibilitychange", loadIfOld); };
  }, [load]);

  useEffect(() => {
    if (!tries) return;
    // Soon, then less often; at once when the connection is back or someone looks again.
    const again = () => { if (document.visibilityState !== "hidden" && navigator.onLine !== false) void load(); };
    const timer = window.setTimeout(again, Math.min(RETRY_MS * 2 ** (tries - 1), REFRESH_MS));
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => { window.clearTimeout(timer); window.removeEventListener("online", again); document.removeEventListener("visibilitychange", again); };
  }, [tries, load]);

  const events = useMemo(() => lists.some(Boolean) || extra.length ? dedupeUpcomingEvents([...lists.flatMap((list) => list ?? []), ...extra]) : null, [lists, extra]);
  const complete = lists.every(Boolean) || !waiting || !patient;
  return { events: complete ? events : null, waiting, problem: !waiting && problem.some(Boolean), retry: () => load(true) };
}
