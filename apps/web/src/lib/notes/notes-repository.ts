import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { getWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";
import { isLifeNote, type LifeNote } from "./note-model";

interface CachedNoteRecord {
  id: string;
  workspaceId: string;
  noteId: string;
  note: LifeNote | null;
  dirty: boolean;
  deleted: boolean;
}

interface CachedAudioRecord {
  id: string;
  workspaceId: string;
  noteId: string;
  blob: Blob;
  dirty: boolean;
}

interface NotesDB extends DBSchema {
  notes: {
    key: string;
    value: CachedNoteRecord;
  };
  audio: {
    key: string;
    value: CachedAudioRecord;
  };
}

let databasePromise: Promise<IDBPDatabase<NotesDB>> | null = null;

function notesDb(): Promise<IDBPDatabase<NotesDB>> {
  databasePromise ??= openDB<NotesDB>("lifeos-notes", 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains("notes")) db.createObjectStore("notes", { keyPath: "id" });
      if (!db.objectStoreNames.contains("audio")) db.createObjectStore("audio", { keyPath: "id" });
    },
  });
  return databasePromise;
}

export function noteCacheRecordId(workspaceId: string, noteId: string): string {
  return `${workspaceId}:${noteId}`;
}

function workspaceHeaders(contentType?: string): HeadersInit {
  const headers: Record<string, string> = { [WORKSPACE_HEADER]: getWorkspaceId() };
  if (contentType) headers["content-type"] = contentType;
  return headers;
}

function belongsToWorkspace(
  record: { workspaceId?: string; noteId?: string },
  workspaceId: string,
): record is { workspaceId: string; noteId: string } {
  return record.workspaceId === workspaceId && typeof record.noteId === "string";
}

async function migrateLegacyNoteRecord(
  db: IDBPDatabase<NotesDB>,
  workspaceId: string,
  noteId: string,
): Promise<void> {
  const legacy = await db.get("notes", noteId) as CachedNoteRecord | undefined;
  const belongsToConfirmedNote = legacy?.note?.id === noteId || (legacy?.deleted === true && legacy.note === null);
  if (!legacy || legacy.workspaceId || legacy.noteId || !belongsToConfirmedNote) return;
  const scopedId = noteCacheRecordId(workspaceId, noteId);
  if (await db.get("notes", scopedId)) return;
  await db.put("notes", { ...legacy, id: scopedId, workspaceId, noteId });
  await db.delete("notes", noteId);
}

async function migrateLegacyAudioRecord(
  db: IDBPDatabase<NotesDB>,
  workspaceId: string,
  noteId: string,
): Promise<CachedAudioRecord | undefined> {
  const scopedId = noteCacheRecordId(workspaceId, noteId);
  const scoped = await db.get("audio", scopedId);
  if (scoped) return scoped;

  // Only claim an unscoped audio blob once the matching note is already known
  // to belong to this workspace. This prevents a workspace switch from adopting
  // another workspace's legacy audio cache by note id alone.
  const scopedNote = await db.get("notes", scopedId);
  if (!scopedNote || !belongsToWorkspace(scopedNote, workspaceId)) return undefined;

  const legacy = await db.get("audio", noteId) as CachedAudioRecord | undefined;
  if (!legacy || legacy.workspaceId || legacy.noteId) return undefined;
  const migrated = { ...legacy, id: scopedId, workspaceId, noteId };
  await db.put("audio", migrated);
  await db.delete("audio", noteId);
  return migrated;
}

async function remoteNotes(): Promise<LifeNote[]> {
  const response = await fetch("/api/notes", {
    cache: "no-store",
    headers: workspaceHeaders(),
  });
  if (!response.ok) throw new Error(`Notes request failed with ${response.status}`);
  const payload = await response.json() as unknown;
  if (!Array.isArray(payload)) return [];
  return payload.filter(isLifeNote);
}

async function cacheRemoteNotes(notes: LifeNote[]): Promise<void> {
  const db = await notesDb();
  const workspaceId = getWorkspaceId();
  for (const note of notes) await migrateLegacyNoteRecord(db, workspaceId, note.id);

  const tx = db.transaction("notes", "readwrite");
  const local = (await tx.store.getAll()).filter((record) => belongsToWorkspace(record, workspaceId));
  const dirtyIds = new Set(local.filter((record) => record.dirty).map((record) => record.noteId));
  const remoteIds = new Set(notes.map((note) => note.id));

  for (const note of notes) {
    if (!dirtyIds.has(note.id)) {
      await tx.store.put({
        id: noteCacheRecordId(workspaceId, note.id),
        workspaceId,
        noteId: note.id,
        note,
        dirty: false,
        deleted: false,
      });
    }
  }
  for (const record of local) {
    if (!record.dirty && !remoteIds.has(record.noteId)) await tx.store.delete(record.id);
  }
  await tx.done;
}

export async function listCachedNotes(): Promise<LifeNote[]> {
  const db = await notesDb();
  const workspaceId = getWorkspaceId();
  const records = await db.getAll("notes");
  return records
    .filter((record) => belongsToWorkspace(record, workspaceId) && !record.deleted && record.note)
    .map((record) => record.note as LifeNote)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function listNotes(): Promise<{ notes: LifeNote[]; source: "cloud" | "cache" }> {
  try {
    const notes = await remoteNotes();
    await cacheRemoteNotes(notes);
    await syncPendingNotes();
    return { notes: await listCachedNotes(), source: "cloud" };
  } catch {
    return { notes: await listCachedNotes(), source: "cache" };
  }
}

async function pushNote(note: LifeNote): Promise<void> {
  const response = await fetch(`/api/notes/${encodeURIComponent(note.id)}`, {
    method: "PUT",
    headers: workspaceHeaders("application/json"),
    body: JSON.stringify(note),
  });
  if (!response.ok) throw new Error(`Note save failed with ${response.status}`);
}

async function pushDelete(id: string): Promise<void> {
  const response = await fetch(`/api/notes/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: workspaceHeaders(),
  });
  if (!response.ok && response.status !== 404) throw new Error(`Note delete failed with ${response.status}`);
}

export async function saveNote(note: LifeNote): Promise<"cloud" | "cache"> {
  const db = await notesDb();
  const workspaceId = getWorkspaceId();
  const id = noteCacheRecordId(workspaceId, note.id);
  const record: CachedNoteRecord = { id, workspaceId, noteId: note.id, note, dirty: true, deleted: false };
  await db.put("notes", record);
  try {
    await pushNote(note);
    await db.put("notes", { ...record, dirty: false });
    return "cloud";
  } catch {
    return "cache";
  }
}

export async function deleteNote(id: string): Promise<"cloud" | "cache"> {
  const db = await notesDb();
  const workspaceId = getWorkspaceId();
  const cacheId = noteCacheRecordId(workspaceId, id);
  const existing = await db.get("notes", cacheId);
  await db.put("notes", {
    id: cacheId,
    workspaceId,
    noteId: id,
    note: existing?.note ?? null,
    dirty: true,
    deleted: true,
  });
  try {
    await pushDelete(id);
    await db.delete("notes", cacheId);
    await db.delete("audio", cacheId);
    return "cloud";
  } catch {
    return "cache";
  }
}

export async function saveNoteAudio(id: string, blob: Blob): Promise<"cloud" | "cache"> {
  const db = await notesDb();
  const workspaceId = getWorkspaceId();
  const cacheId = noteCacheRecordId(workspaceId, id);
  const record: CachedAudioRecord = { id: cacheId, workspaceId, noteId: id, blob, dirty: true };
  await db.put("audio", record);
  try {
    const response = await fetch(`/api/notes/${encodeURIComponent(id)}/audio`, {
      method: "PUT",
      headers: workspaceHeaders(blob.type || "audio/webm"),
      body: blob,
    });
    if (!response.ok) throw new Error(`Audio save failed with ${response.status}`);
    await db.put("audio", { ...record, dirty: false });
    return "cloud";
  } catch {
    return "cache";
  }
}

export async function getNoteAudio(id: string): Promise<Blob | null> {
  const db = await notesDb();
  const workspaceId = getWorkspaceId();
  const cacheId = noteCacheRecordId(workspaceId, id);
  const cached = await db.get("audio", cacheId) ?? await migrateLegacyAudioRecord(db, workspaceId, id);
  if (cached?.blob) return cached.blob;
  try {
    const response = await fetch(`/api/notes/${encodeURIComponent(id)}/audio`, {
      cache: "no-store",
      headers: workspaceHeaders(),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Audio request failed with ${response.status}`);
    const blob = await response.blob();
    await db.put("audio", { id: cacheId, workspaceId, noteId: id, blob, dirty: false });
    return blob;
  } catch {
    return null;
  }
}

export async function syncPendingNotes(): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  const db = await notesDb();
  const workspaceId = getWorkspaceId();
  const records = (await db.getAll("notes")).filter((record) => belongsToWorkspace(record, workspaceId));
  for (const record of records.filter((item) => item.dirty)) {
    try {
      if (record.deleted) {
        await pushDelete(record.noteId);
        await db.delete("notes", record.id);
        await db.delete("audio", record.id);
      } else if (record.note) {
        await pushNote(record.note);
        await db.put("notes", { ...record, dirty: false });
      }
    } catch {
      // Keep the record dirty and retry the next time LifeOS is online.
    }
  }

  const audioRecords = (await db.getAll("audio")).filter((record) => belongsToWorkspace(record, workspaceId));
  for (const record of audioRecords.filter((item) => item.dirty)) {
    try {
      const response = await fetch(`/api/notes/${encodeURIComponent(record.noteId)}/audio`, {
        method: "PUT",
        headers: workspaceHeaders(record.blob.type || "audio/webm"),
        body: record.blob,
      });
      if (!response.ok) continue;
      await db.put("audio", { ...record, dirty: false });
    } catch {
      // Keep local audio available and retry later.
    }
  }
}
