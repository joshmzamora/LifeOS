import type { LifeOSSnapshot } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import type { LifeNote } from "@/lib/notes/note-model";
import {
  createFullWorkspaceBackup,
  fullBackupItemCount,
  LIFEOS_FULL_BACKUP_FORMAT,
  parseFullWorkspaceBackup,
} from "./full-workspace-backup";

const WORKSPACE_ID = "workspace_12345678901234567890";
const SNAPSHOT: LifeOSSnapshot = {
  schemaVersion: 2,
  events: [],
  tasks: [{
    id: "task-1",
    title: "Finish lab",
    priority: "high",
    schedulingType: "flexible",
    completed: false,
    createdAt: "2026-08-18T10:00:00.000Z",
    updatedAt: "2026-08-18T10:00:00.000Z",
  }],
  routines: [],
  workSessions: [],
};
const NOTE: LifeNote = {
  version: 1,
  id: "note-12345678",
  mode: "voice",
  title: "Lecture recap",
  createdAt: "2026-08-18T10:30:00.000Z",
  updatedAt: "2026-08-18T10:35:00.000Z",
  pinned: false,
  links: [{ kind: "date", id: "2026-08-18", label: "Today" }],
  transcript: "Review the free body diagram before class.",
  audio: {
    mimeType: "audio/webm",
    durationMs: 15_000,
    byteLength: 3,
    available: true,
  },
};

describe("full workspace backup", () => {
  it("round-trips schedule, personal state, notes, and voice audio", () => {
    const backup = createFullWorkspaceBackup({
      snapshot: SNAPSHOT,
      workspaceId: WORKSPACE_ID,
      exportedAt: "2026-08-18T11:00:00.000Z",
      personalState: {
        gym: { version: 1, history: [{ id: "workout-1" }] },
        academics: { version: 2, courses: [{ id: "course-1" }] },
        preferences: { timeFormat: "12h" },
      },
      notes: [NOTE],
      audio: [{
        noteId: NOTE.id,
        mimeType: "audio/webm",
        byteLength: 3,
        dataBase64: "AQID",
      }],
    });

    expect(backup.format).toBe(LIFEOS_FULL_BACKUP_FORMAT);
    expect(backup.completeness).toEqual({
      audioExpected: 1,
      audioIncluded: 1,
      missingAudioNoteIds: [],
    });
    expect(fullBackupItemCount(backup)).toBe(2);
    expect(parseFullWorkspaceBackup(JSON.stringify(backup))).toEqual(backup);
  });

  it("records missing audio explicitly instead of silently calling the backup complete", () => {
    const backup = createFullWorkspaceBackup({
      snapshot: SNAPSHOT,
      workspaceId: WORKSPACE_ID,
      notes: [NOTE],
      missingAudioNoteIds: [NOTE.id, NOTE.id],
    });

    expect(backup.completeness).toEqual({
      audioExpected: 1,
      audioIncluded: 0,
      missingAudioNoteIds: [NOTE.id],
    });
  });

  it("normalizes legacy snapshots while keeping the full-backup envelope current", () => {
    const serialized = JSON.stringify({
      format: LIFEOS_FULL_BACKUP_FORMAT,
      version: 1,
      exportedAt: "2026-08-18T11:00:00.000Z",
      workspaceId: WORKSPACE_ID,
      snapshot: { schemaVersion: 1, events: [], tasks: [], routines: [] },
      personalState: { gym: null, academics: null, preferences: null },
      notes: [],
      audio: [],
      completeness: { audioExpected: 0, audioIncluded: 0, missingAudioNoteIds: [] },
    });

    expect(parseFullWorkspaceBackup(serialized).snapshot).toMatchObject({
      schemaVersion: 2,
      workSessions: [],
    });
  });

  it("rejects mismatched or unsafe backup contents", () => {
    expect(() => createFullWorkspaceBackup({ snapshot: SNAPSHOT, workspaceId: "short" }))
      .toThrow("recovery key is invalid");

    expect(() => createFullWorkspaceBackup({
      snapshot: SNAPSHOT,
      workspaceId: WORKSPACE_ID,
      notes: [NOTE],
      audio: [{ noteId: "unknown-note", mimeType: "audio/webm", byteLength: 3, dataBase64: "AQID" }],
    })).toThrow("does not belong to a saved note");

    const valid = createFullWorkspaceBackup({
      snapshot: SNAPSHOT,
      workspaceId: WORKSPACE_ID,
      notes: [NOTE],
      audio: [{ noteId: NOTE.id, mimeType: "audio/webm", byteLength: 3, dataBase64: "AQID" }],
    });
    const tampered = { ...valid, completeness: { ...valid.completeness, audioIncluded: 0 } };
    expect(() => parseFullWorkspaceBackup(JSON.stringify(tampered)))
      .toThrow("does not match its contents");
  });
});
