"use client";

import type { Task, WorkSession } from "@lifeos/core";
import { useEffect, useRef } from "react";

/** A task checked off by mistake is usually put back within this time, and its reserved time with it. */
const SETTLE_MS = 8_000;

/** Reserved time that is still ahead, for tasks that are finished. A task that isn't in the list may only not have loaded. */
export function sessionsToFree(tasks: readonly Task[], sessions: readonly WorkSession[], now: number): string[] {
  const finished = new Set(tasks.filter((task) => task.completed).map((task) => task.id));
  return sessions.filter((session) => session.status === "planned" && finished.has(session.taskId) && Date.parse(session.plannedEnd) > now).map((session) => session.id);
}

/**
 * Finishing a task frees the time reserved for it. Tasks are in a person's shared list and reserved time in the
 * device's own workspace, so only the app sees both. It also catches up on tasks finished on another device.
 */
export function useFreeFinishedTime(tasks: readonly Task[], sessions: readonly WorkSession[], skip: (id: string, reason: string) => Promise<unknown>): void {
  const asked = useRef(new Set<string>());
  const latest = useRef(skip);
  useEffect(() => { latest.current = skip; }, [skip]);
  const ids = sessionsToFree(tasks, sessions, 0).join();
  useEffect(() => {
    if (!ids) return;
    const timer = window.setTimeout(async () => {
      // One after the other: each changes the same workspace.
      for (const id of sessionsToFree(tasks, sessions, Date.now())) {
        if (asked.current.has(id)) continue;
        asked.current.add(id);
        // Another device may have freed it already. Planning still works either way.
        await latest.current(id, "Task completed.").catch(() => undefined);
      }
    }, SETTLE_MS);
    return () => window.clearTimeout(timer);
    // Only a different set of sessions starts the wait again, not every edit to a task.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);
}
