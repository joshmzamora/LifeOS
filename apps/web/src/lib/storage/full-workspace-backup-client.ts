import { profileLocalStorage } from "@/lib/storage/profile-storage";
import type { LifeOSSnapshot } from "@lifeos/core";
import { getNoteAudio, listNotes } from "@/lib/notes/notes-repository";
import { getWorkspaceId } from "./workspace";
import {
  createFullWorkspaceBackup,
  type FullBackupAudioAttachment,
  type FullBackupPersonalStateNamespace,
  type LifeOSFullWorkspaceBackup,
} from "./full-workspace-backup";

const PERSONAL_STATE_KEYS: Record<FullBackupPersonalStateNamespace, string> = {
  gym: "lifeos.gym.v1",
  academics: "lifeos.academics.v1",
  preferences: "lifeos.preferences",
};

function readStoredJson(storage: Pick<Storage, "getItem">, key: string): unknown | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize));
    for (const byte of chunk) binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export async function encodeBackupAudio(noteId: string, blob: Blob): Promise<FullBackupAudioAttachment> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return {
    noteId,
    mimeType: blob.type || "audio/webm",
    byteLength: bytes.byteLength,
    dataBase64: bytesToBase64(bytes),
  };
}

export function decodeBackupAudio(attachment: FullBackupAudioAttachment): Blob {
  const bytes = base64ToBytes(attachment.dataBase64);
  if (bytes.byteLength !== attachment.byteLength) {
    throw new Error(`Backup audio for ${attachment.noteId} has an invalid byte length.`);
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: attachment.mimeType });
}

export async function collectFullWorkspaceBackup(
  snapshot: LifeOSSnapshot,
  options: {
    workspaceId?: string;
    storage?: Pick<Storage, "getItem">;
    includeAudio?: boolean;
    exportedAt?: string;
  } = {},
): Promise<LifeOSFullWorkspaceBackup> {
  const storage = options.storage ?? profileLocalStorage();
  const workspaceId = options.workspaceId ?? getWorkspaceId();
  const { notes } = await listNotes();
  const audio: FullBackupAudioAttachment[] = [];
  const missingAudioNoteIds: string[] = [];

  if (options.includeAudio !== false) {
    for (const note of notes) {
      if (!note.audio?.available) continue;
      const blob = await getNoteAudio(note.id);
      if (!blob) {
        missingAudioNoteIds.push(note.id);
        continue;
      }
      audio.push(await encodeBackupAudio(note.id, blob));
    }
  } else {
    missingAudioNoteIds.push(...notes.filter((note) => note.audio?.available).map((note) => note.id));
  }

  return createFullWorkspaceBackup({
    snapshot,
    workspaceId,
    exportedAt: options.exportedAt,
    personalState: {
      gym: readStoredJson(storage, PERSONAL_STATE_KEYS.gym),
      academics: readStoredJson(storage, PERSONAL_STATE_KEYS.academics),
      preferences: readStoredJson(storage, PERSONAL_STATE_KEYS.preferences),
    },
    notes,
    audio,
    missingAudioNoteIds,
  });
}

export function downloadFullWorkspaceBackup(backup: LifeOSFullWorkspaceBackup): void {
  const date = backup.exportedAt.slice(0, 10);
  const blob = new Blob([`${JSON.stringify(backup, null, 2)}\n`], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `lifeos-full-backup-${date}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function writeBackupPersonalState(
  backup: LifeOSFullWorkspaceBackup,
  storage: Pick<Storage, "setItem"> = profileLocalStorage(),
): void {
  for (const namespace of Object.keys(PERSONAL_STATE_KEYS) as FullBackupPersonalStateNamespace[]) {
    const value = backup.personalState[namespace];
    if (value === null) continue;
    storage.setItem(PERSONAL_STATE_KEYS[namespace], JSON.stringify(value));
  }
}
