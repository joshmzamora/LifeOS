"use client";
import { profileLocalStorage, profileStorageEventKey } from "@/lib/storage/profile-storage";
import type { Task } from "@lifeos/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { parseTodoOperation, projectTodo, type TodoOperation, type TodoSnapshot } from "@/lib/storage/shared-todos";
import { connectSharedTodos } from "@/lib/storage/shared-todos-live";
import { getWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { TODO_PROFILE_HEADER } from "@/lib/storage/profile-todos-routing";

const CACHE = "lifeos.shared-josh-todos.cache.v1";
const QUEUE = "lifeos.shared-josh-todos.op.v1:";
let lastQueuedAt = 0;
function queuedAt() { return lastQueuedAt = Math.max(Date.now(), lastQueuedAt + 0.01); }

function pending(): TodoOperation[] {
  const operations: TodoOperation[] = [];
  try {
  for (let index = 0; index < profileLocalStorage().length; index++) {
    const key = profileLocalStorage().key(index);
    if (!key?.startsWith(QUEUE)) continue;
    try {
      const op = parseTodoOperation(JSON.parse(profileLocalStorage().getItem(key) ?? "null"));
      if (op) operations.push(op);
    } catch { /* Ignore malformed records without deleting recoverable data. */ }
  }
  } catch { return operations; }
  return operations.sort((a, b) => (a.queuedAt ?? 0) - (b.queuedAt ?? 0) || a.id.localeCompare(b.id));
}

export function useSharedTodos(legacyTasks: Task[]) {
  const base = useRef<TodoSnapshot>({ revision: -1, tasks: [] });
  const running = useRef(false);
  const alive = useRef(true);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [status, setStatus] = useState("Connecting…");
  const channel = useRef<BroadcastChannel | null>(null);
  const rendered = useRef("");
  const live = useRef(false);
  const redraw = useCallback(() => {
    if (!alive.current) return;
    const next = pending().reduce((list, op) => projectTodo(list, op, new Date(op.queuedAt ?? 0).toISOString()), base.current.tasks);
    const signature = JSON.stringify(next);
    if (signature !== rendered.current) { rendered.current = signature; setTasks(next); }
  }, []);

  const sync = useCallback(async () => {
    if (running.current || !alive.current) return;
    running.current = true;
    try {
      for (;;) {
        const op = pending()[0];
        const response = await fetch("/api/shared-todos", {
          method: op ? "POST" : "GET", cache: "no-store", signal: AbortSignal.timeout(8000),
          headers: { [WORKSPACE_HEADER]: getWorkspaceId(), [TODO_PROFILE_HEADER]: resolvePersonalProfile(profileLocalStorage())?.id ?? "none", "content-type": "application/json" },
          ...(op ? { body: JSON.stringify(op) } : {}),
        });
        if (!response.ok) throw new Error(`Sync failed (${response.status}). Changes are saved on this device.`);
        const snapshot = await response.json() as TodoSnapshot;
        if (!Array.isArray(snapshot.tasks) || !Number.isSafeInteger(snapshot.revision)) throw new Error("Invalid sync response.");
        if (snapshot.revision >= base.current.revision) base.current = snapshot;
        if (op) profileLocalStorage().removeItem(QUEUE + op.id);
        try { profileLocalStorage().setItem(CACHE, JSON.stringify(base.current)); } catch { /* Queue remains durable. */ }
        redraw();
        if (!op && !pending().length) break;
        channel.current?.postMessage("changed");
      }
      if (alive.current) setStatus(pending().length ? "Saving…" : "All changes saved");
    } catch {
      if (alive.current) setStatus(pending().length ? "Saved on this device · Waiting to sync" : "Offline · Showing saved list");
    } finally {
      running.current = false;
    }
  }, [redraw]);

  const mutate = useCallback(async (kind: TodoOperation["kind"], taskId: string, patch: Partial<Task>, id = crypto.randomUUID()) => {
    const op = parseTodoOperation({ id, taskId, kind, patch, queuedAt: queuedAt() });
    if (!op) throw new Error("Enter a task title under 500 characters.");
    // Persist before acknowledging the edit. Storage failures keep the user's draft intact.
    profileLocalStorage().setItem(QUEUE + op.id, JSON.stringify(op));
    redraw();
    setStatus("Saving…");
    void sync();
  }, [redraw, sync]);

  useEffect(() => {
    alive.current = true;
    const stopLive = connectSharedTodos(snapshot => {
      if (snapshot.revision < base.current.revision) return;
      base.current = snapshot;
      try { profileLocalStorage().setItem(CACHE, JSON.stringify(snapshot)); } catch { /* Optional snapshot cache. */ }
      redraw();
      setStatus(pending().length ? "Saving…" : "All changes saved");
    }, connected => { live.current = connected; }, getWorkspaceId(), resolvePersonalProfile(profileLocalStorage())?.id ?? "none");
    const initialFrame = requestAnimationFrame(() => {
    try {
      const cached = JSON.parse(profileLocalStorage().getItem(CACHE) ?? "null") as TodoSnapshot | null;
      if (cached && Array.isArray(cached.tasks) && Number.isSafeInteger(cached.revision) && cached.revision >= base.current.revision) base.current = cached;
      redraw();
    } catch { /* The server can still load a fresh list. */ }
    void sync();
    });
    if (typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel(`lifeos-todos:${getWorkspaceId()}`);
      channel.current.onmessage = () => { void sync(); };
    }
    const resume = () => { if (document.visibilityState === "visible") { redraw(); void sync(); } };
    const storage = (event: StorageEvent) => { if (profileStorageEventKey(event.key)?.startsWith(QUEUE)) resume(); };
    const timer = window.setInterval(() => { if (!live.current || pending().length) resume(); }, 2000);
    window.addEventListener("online", resume);
    window.addEventListener("focus", resume);
    window.addEventListener("storage", storage);
    document.addEventListener("visibilitychange", resume);
    return () => {
      alive.current = false;
      stopLive();
      cancelAnimationFrame(initialFrame);
      clearInterval(timer);
      window.removeEventListener("online", resume);
      window.removeEventListener("focus", resume);
      window.removeEventListener("storage", storage);
      document.removeEventListener("visibilitychange", resume);
      channel.current?.close();
      channel.current = null;
    };
  }, [redraw, sync]);

  useEffect(() => {
    const migrationFrame = requestAnimationFrame(() => {
    // Insert-only server imports are safe to repeat across devices, and respect tombstones.
    for (const task of legacyTasks) {
      const marker = `lifeos.shared-josh-todos.imported:${task.id}`;
      try {
        if (profileLocalStorage().getItem(marker)) continue;
        const legacyId = task.notes?.split("\n").find(line => line.startsWith("Legacy To Do ID: "))?.slice("Legacy To Do ID: ".length);
        const taskId = legacyId ? `legacy:${legacyId}` : task.id;
        const op = parseTodoOperation({ id: `import:${task.id}`, taskId, kind: "import", patch: task, queuedAt: queuedAt() });
        if (!op) continue;
        profileLocalStorage().setItem(QUEUE + op.id, JSON.stringify(op));
        profileLocalStorage().setItem(marker, "1");
      } catch { setStatus("Could not save migration locally. Free browser storage and retry."); }
    }
    redraw();
    void sync();
    });
    return () => cancelAnimationFrame(migrationFrame);
  }, [legacyTasks, redraw, sync]);

  return { tasks, status, mutate, retry: sync };
}
