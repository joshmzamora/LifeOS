"use client";

import { openDB, type IDBPDatabase } from "idb";
import * as Y from "yjs";
import { getWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";
import { documentMatchesRemote, emptyDocumentUpdate } from "./todo-document";

const REMOTE = Symbol("remote");
const LOCAL_CACHE = Symbol("local-cache");
const sessions = new Map<string, DocumentSession>();

/** IndexedDB transactions serialize log compaction with writes from other tabs. */
async function compact(db: IDBPDatabase) {
  const tx = db.transaction("updates", "readwrite");
  const updates: Uint8Array[] = await tx.store.getAll();
  const snapshot = updates.length ? Y.mergeUpdates(updates) : emptyDocumentUpdate();
  if (updates.length > 1) {
    await tx.store.clear();
    await tx.store.add(snapshot);
  }
  await tx.done;
  return snapshot;
}

export class DocumentSession {
  readonly doc = new Y.Doc();
  readonly ready: Promise<void>;
  private db?: IDBPDatabase;
  private cacheAvailable = false;
  private writes = 0;
  private dirty = false;
  private busy = false;
  private revision = "";
  private remoteVector?: Uint8Array;
  private changes = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private poll?: ReturnType<typeof setInterval>;
  private listeners = new Set<() => void>();
  private status = "Opening document…";

  constructor(private workspaceId: string) {
    Y.applyUpdate(this.doc, emptyDocumentUpdate());
    this.ready = this.open();
  }

  private async open() {
    try {
      this.db = await openDB(`lifeos.todo-document.v1.${this.workspaceId}`, 1, {
        upgrade: db => db.createObjectStore("updates", { autoIncrement: true }),
      });
      Y.applyUpdate(this.doc, await compact(this.db), LOCAL_CACHE);
      this.cacheAvailable = true;
    } catch { /* Online editing also works if local storage is unavailable. */ }
    this.doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (this.db) {
        void this.db.add("updates", update).then(async () => {
          if (++this.writes % 500 === 0 && this.db) await compact(this.db);
        }).catch(() => {
          this.cacheAvailable = false;
          if (this.dirty) this.setStatus("Device storage unavailable · waiting to sync");
        });
      }
      if (origin === REMOTE) return;
      this.dirty = true;
      this.changes++;
      this.setStatus(navigator.onLine ? "Saving…" : this.offlineStatus());
      this.schedule();
    });
    window.addEventListener("online", this.refresh);
    void this.sync();
  }

  private offlineStatus() {
    return this.cacheAvailable ? "Offline · on this device" : "Offline · keep this tab open";
  }

  private setStatus(text: string) {
    if (text === this.status) return;
    this.status = text;
    this.listeners.forEach(listener => listener());
  }

  getStatus = () => this.status;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) {
      this.poll = setInterval(this.refresh, 5000);
      window.addEventListener("focus", this.refresh);
      document.addEventListener("visibilitychange", this.refresh);
      window.addEventListener("offline", this.markOffline);
      void this.ready.then(this.refresh);
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size) return;
      clearInterval(this.poll);
      window.removeEventListener("focus", this.refresh);
      document.removeEventListener("visibilitychange", this.refresh);
      window.removeEventListener("offline", this.markOffline);
    };
  };
  private markOffline = () => this.setStatus(this.offlineStatus());
  refresh = () => {
    if (document.visibilityState !== "hidden") void this.sync();
  };

  private schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.sync();
    }, 450);
  }

  private async sync() {
    if (this.busy) return;
    if (!navigator.onLine) { this.markOffline(); return; }
    this.busy = true;
    const changes = this.changes;
    const headers = { [WORKSPACE_HEADER]: this.workspaceId, "content-type": "application/octet-stream" };
    try {
      const post = this.dirty && this.remoteVector !== undefined;
      const url = "/api/todo-document" + (!post && this.revision ? "?revision=" + this.revision : "");
      const response = await fetch(url, {
        method: post ? "POST" : "GET", headers, cache: "no-store", signal: AbortSignal.timeout(15000),
        ...(post ? { body: new Uint8Array(Y.encodeStateAsUpdate(this.doc, this.remoteVector)) } : {}),
      });
      if (response.status !== 304) {
        if (!response.ok) throw new Error(response.status === 413 ? "Document is too large to sync" : "Sync paused");
        const update = new Uint8Array(await response.arrayBuffer());
        this.remoteVector = Y.encodeStateVectorFromUpdate(update);
        Y.applyUpdate(this.doc, update, REMOTE);
        this.revision = response.headers.get("x-document-revision") ?? "";
        // A successful write acknowledges the sent edit, even if server GC compacted its undo history.
        this.dirty = changes !== this.changes || (!post && !documentMatchesRemote(this.doc, update, this.remoteVector));
      }
      this.setStatus(this.dirty ? "Saving…" : "Saved");
      if (this.dirty) this.schedule();
    } catch (error) {
      const reason = error instanceof Error && error.message === "Document is too large to sync" ? error.message : "Sync paused";
      this.setStatus(navigator.onLine ? reason + (this.cacheAvailable ? " · on this device" : " · keep this tab open") : this.offlineStatus());
    } finally {
      this.busy = false;
    }
  }
}

export function openTodoDocument() {
  const workspaceId = getWorkspaceId();
  let session = sessions.get(workspaceId);
  if (!session) {
    session = new DocumentSession(workspaceId);
    sessions.set(workspaceId, session);
  }
  return session;
}
