"use client";

import { openDB, type IDBPDatabase } from "idb";
import * as Y from "yjs";
import { getWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";
import { onLeavingWorkspace } from "@/lib/storage/unsent-changes";
import { TASK_LIST_IMPORT, type DocumentTaskSections } from "./todo-document-import";
import { compactUpdate, emptyDocumentUpdate, hasUnsentChanges } from "./todo-document";
import { documentDatabaseName } from "./todo-document-unsent";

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
  private failures = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private poll?: ReturnType<typeof setInterval>;
  private listeners = new Set<() => void>();
  private status = "Opening document…";

  constructor(private workspaceId: string) {
    Y.applyUpdate(this.doc, emptyDocumentUpdate());
    this.ready = this.open();
  }

  private taskSource?: () => DocumentTaskSections;

  offerTaskLists(source: () => DocumentTaskSections) {
    if (this.doc.getMap("meta").has(TASK_LIST_IMPORT)) return;
    this.taskSource = source;
    this.schedule();
  }

  private async open() {
    try {
      this.db = await openDB(documentDatabaseName(this.workspaceId), 1, {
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

  /** Resolves to whether everything written here has reached the workspace. */
  async send(): Promise<boolean> {
    await this.ready;
    const failures = this.failures;
    // Until the workspace has answered once, writing from an earlier launch may still be waiting.
    while (this.dirty || !this.remoteVector) {
      if (!navigator.onLine || this.failures > failures + 1) return false;
      await this.sync();
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return true;
  }

  private async sync() {
    if (this.busy) return;
    if (!navigator.onLine) { this.markOffline(); return; }
    this.busy = true;
    try {
      const post = this.dirty && this.remoteVector !== undefined;
      const source = !post && this.remoteVector ? this.taskSource : undefined;
      const sections = source?.();
      const importing = !!sections?.length;
      if (source && !importing) this.taskSource = undefined;
      const query = importing ? "?import=task-lists" : !post && this.revision ? "?revision=" + this.revision : "";
      const url = "/api/todo-document" + query;
      const headers = { [WORKSPACE_HEADER]: this.workspaceId, "content-type": importing ? "application/json" : "application/octet-stream" };
      const request = (body?: Uint8Array<ArrayBuffer> | string) => fetch(url, {
        method: post || importing ? "POST" : "GET", headers, cache: "no-store", signal: AbortSignal.timeout(15000), body,
      });
      const vector = this.remoteVector;
      const edits = post ? new Uint8Array(Y.encodeStateAsUpdate(this.doc, vector)) : undefined;
      let sent = this.changes;
      let response = await request(edits ?? (importing ? JSON.stringify(sections) : undefined));
      if (response.status === 413 && edits && vector) {
        // Undo still holds text that was deleted to get back under the limit. Try once without it.
        const smaller = new Uint8Array(compactUpdate(this.doc, vector));
        sent = this.changes;
        if (smaller.length < edits.length) response = await request(smaller);
      }
      if (response.status !== 304) {
        if (!response.ok) throw new Error(response.status === 413 ? "Document is too large to sync" : "Sync paused");
        const update = new Uint8Array(await response.arrayBuffer());
        this.remoteVector = Y.encodeStateVectorFromUpdate(update);
        // Applying another device's deletions first would make unsent words here look deliberately deleted,
        // so anything the Worker hasn't seen goes out before its copy comes in.
        // A successful write acknowledges the sent edits, even if the Worker compacted their undo history.
        this.dirty = sent !== this.changes || (!post && hasUnsentChanges(this.doc, update, this.remoteVector));
        if (!this.dirty) {
          Y.applyUpdate(this.doc, update, REMOTE);
          this.revision = response.headers.get("x-document-revision") ?? "";
        }
      }
      this.setStatus(this.dirty ? "Saving…" : "Saved");
      if (this.doc.getMap("meta").has(TASK_LIST_IMPORT)) this.taskSource = undefined;
      if (this.dirty || this.taskSource) this.schedule();
    } catch (error) {
      this.failures++;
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
    const opened = new DocumentSession(workspaceId);
    session = opened;
    sessions.set(workspaceId, opened);
    onLeavingWorkspace(() => opened.send());
  }
  return session;
}
