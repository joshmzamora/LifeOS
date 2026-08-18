import { normalizeLifeOSSnapshot, type LifeOSSnapshot } from "@lifeos/core";
import { isLifeNote, type LifeNote } from "@/lib/notes/note-model";
import { WORKSPACE_ID_PATTERN } from "./workspace";

export const LIFEOS_FULL_BACKUP_FORMAT = "lifeos-full-workspace-backup";
export const LIFEOS_FULL_BACKUP_VERSION = 1;

export type FullBackupPersonalStateNamespace = "gym" | "academics" | "preferences";

export interface FullBackupAudioAttachment {
  noteId: string;
  mimeType: string;
  byteLength: number;
  dataBase64: string;
}

export interface FullBackupCompleteness {
  audioExpected: number;
  audioIncluded: number;
  missingAudioNoteIds: string[];
}

export interface LifeOSFullWorkspaceBackup {
  format: typeof LIFEOS_FULL_BACKUP_FORMAT;
  version: typeof LIFEOS_FULL_BACKUP_VERSION;
  exportedAt: string;
  workspaceId: string;
  snapshot: LifeOSSnapshot;
  personalState: Record<FullBackupPersonalStateNamespace, unknown | null>;
  notes: LifeNote[];
  audio: FullBackupAudioAttachment[];
  completeness: FullBackupCompleteness;
}

interface CreateFullBackupInput {
  snapshot: LifeOSSnapshot;
  workspaceId: string;
  personalState?: Partial<Record<FullBackupPersonalStateNamespace, unknown | null>>;
  notes?: LifeNote[];
  audio?: FullBackupAudioAttachment[];
  missingAudioNoteIds?: string[];
  exportedAt?: string;
}

const NOTE_ID_PATTERN = /^[a-zA-Z0-9-]{8,80}$/;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function validSnapshot(value: unknown): value is LifeOSSnapshot {
  if (!isRecord(value)) return false;
  return (value.schemaVersion === 1 || value.schemaVersion === 2)
    && Array.isArray(value.events)
    && Array.isArray(value.tasks)
    && Array.isArray(value.routines)
    && (value.workSessions === undefined || Array.isArray(value.workSessions));
}

function validAudioAttachment(value: unknown): value is FullBackupAudioAttachment {
  if (!isRecord(value)) return false;
  return typeof value.noteId === "string"
    && NOTE_ID_PATTERN.test(value.noteId)
    && typeof value.mimeType === "string"
    && value.mimeType.length > 0
    && value.mimeType.length <= 120
    && Number.isSafeInteger(value.byteLength)
    && Number(value.byteLength) >= 0
    && typeof value.dataBase64 === "string"
    && BASE64_PATTERN.test(value.dataBase64);
}

function normalizedPersonalState(
  value?: Partial<Record<FullBackupPersonalStateNamespace, unknown | null>>,
): Record<FullBackupPersonalStateNamespace, unknown | null> {
  return {
    gym: value?.gym ?? null,
    academics: value?.academics ?? null,
    preferences: value?.preferences ?? null,
  };
}

function normalizedMissingAudio(ids: string[]): string[] {
  return [...new Set(ids.filter((id) => NOTE_ID_PATTERN.test(id)))].sort();
}

export function createFullWorkspaceBackup(input: CreateFullBackupInput): LifeOSFullWorkspaceBackup {
  if (!WORKSPACE_ID_PATTERN.test(input.workspaceId)) {
    throw new Error("Workspace recovery key is invalid.");
  }

  const notes = input.notes ?? [];
  if (!notes.every(isLifeNote)) throw new Error("Backup contains an invalid note.");
  const noteIds = new Set<string>();
  for (const note of notes) {
    if (noteIds.has(note.id)) throw new Error("Backup contains duplicate notes.");
    noteIds.add(note.id);
  }

  const audio = input.audio ?? [];
  if (!audio.every(validAudioAttachment)) throw new Error("Backup contains invalid note audio.");
  const audioIds = new Set<string>();
  for (const attachment of audio) {
    if (!noteIds.has(attachment.noteId)) throw new Error("Backup audio does not belong to a saved note.");
    if (audioIds.has(attachment.noteId)) throw new Error("Backup contains duplicate note audio.");
    audioIds.add(attachment.noteId);
  }

  const missingAudioNoteIds = normalizedMissingAudio(input.missingAudioNoteIds ?? [])
    .filter((id) => noteIds.has(id) && !audioIds.has(id));
  const audioExpected = notes.filter((note) => note.audio?.available).length;

  return {
    format: LIFEOS_FULL_BACKUP_FORMAT,
    version: LIFEOS_FULL_BACKUP_VERSION,
    exportedAt: input.exportedAt ?? new Date().toISOString(),
    workspaceId: input.workspaceId,
    snapshot: normalizeLifeOSSnapshot(input.snapshot),
    personalState: normalizedPersonalState(input.personalState),
    notes: notes.map((note) => structuredClone(note)),
    audio: audio.map((attachment) => ({ ...attachment })),
    completeness: {
      audioExpected,
      audioIncluded: audio.length,
      missingAudioNoteIds,
    },
  };
}

export function parseFullWorkspaceBackup(serialized: string): LifeOSFullWorkspaceBackup {
  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw new Error("This file is not valid JSON.");
  }

  if (!isRecord(value)
    || value.format !== LIFEOS_FULL_BACKUP_FORMAT
    || value.version !== LIFEOS_FULL_BACKUP_VERSION
    || typeof value.exportedAt !== "string"
    || typeof value.workspaceId !== "string"
    || !WORKSPACE_ID_PATTERN.test(value.workspaceId)
    || !validSnapshot(value.snapshot)
    || !isRecord(value.personalState)
    || !Array.isArray(value.notes)
    || !Array.isArray(value.audio)
    || !isRecord(value.completeness)) {
    throw new Error("This is not a supported LifeOS full backup.");
  }

  const notes = value.notes.filter(isLifeNote);
  if (notes.length !== value.notes.length) throw new Error("Backup contains an invalid note.");
  const audio = value.audio.filter(validAudioAttachment);
  if (audio.length !== value.audio.length) throw new Error("Backup contains invalid note audio.");

  const completeness = value.completeness;
  if (!Number.isSafeInteger(completeness.audioExpected)
    || Number(completeness.audioExpected) < 0
    || !Number.isSafeInteger(completeness.audioIncluded)
    || Number(completeness.audioIncluded) < 0
    || !Array.isArray(completeness.missingAudioNoteIds)
    || !completeness.missingAudioNoteIds.every((id) => typeof id === "string")) {
    throw new Error("Backup completeness metadata is invalid.");
  }

  const recreated = createFullWorkspaceBackup({
    snapshot: normalizeLifeOSSnapshot(value.snapshot),
    workspaceId: value.workspaceId,
    personalState: {
      gym: value.personalState.gym ?? null,
      academics: value.personalState.academics ?? null,
      preferences: value.personalState.preferences ?? null,
    },
    notes,
    audio,
    missingAudioNoteIds: completeness.missingAudioNoteIds as string[],
    exportedAt: value.exportedAt,
  });

  if (recreated.completeness.audioExpected !== completeness.audioExpected
    || recreated.completeness.audioIncluded !== completeness.audioIncluded) {
    throw new Error("Backup completeness metadata does not match its contents.");
  }
  return recreated;
}

export function fullBackupItemCount(backup: LifeOSFullWorkspaceBackup): number {
  return backup.snapshot.events.length
    + backup.snapshot.tasks.length
    + backup.snapshot.routines.length
    + backup.snapshot.workSessions.length
    + backup.notes.length;
}
