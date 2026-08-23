import { EMPTY_SNAPSHOT, type LifeOSSnapshot } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import type { LifeNote } from "@/lib/notes/note-model";
import { createFullWorkspaceBackup } from "./full-workspace-backup";
import { assertEmptyWorkspaceRestoreReady, preflightFullWorkspaceRestore } from "./full-workspace-restore-preflight";

const SOURCE_WORKSPACE = "workspace_12345678901234567890";
const TARGET_WORKSPACE = "workspace_abcdefghij1234567890";

function snapshotWithTask(id = "task-1"): LifeOSSnapshot {
  return {
    ...EMPTY_SNAPSHOT,
    tasks: [{
      id,
      title: "Finish lab",
      priority: "high",
      schedulingType: "flexible",
      completed: false,
      createdAt: "2026-08-18T10:00:00.000Z",
      updatedAt: "2026-08-18T10:00:00.000Z",
    }],
  };
}

function note(id = "note-12345678"): LifeNote {
  return {
    version: 1,
    id,
    mode: "voice",
    title: "Lecture recap",
    createdAt: "2026-08-18T10:00:00.000Z",
    updatedAt: "2026-08-18T10:05:00.000Z",
    pinned: false,
    links: [],
    transcript: "Review the lecture.",
  };
}

describe("full workspace restore preflight", () => {
  it("allows a complete backup into an empty workspace", () => {
    const backup = createFullWorkspaceBackup({
      snapshot: snapshotWithTask(),
      workspaceId: SOURCE_WORKSPACE,
      notes: [note()],
      personalState: { gym: { version: 1 }, academics: null, preferences: null },
    });
    const preflight = preflightFullWorkspaceRestore(backup, {
      snapshot: EMPTY_SNAPSHOT,
      notes: [],
      personalState: { gym: null, academics: null, preferences: null },
      workspaceId: TARGET_WORKSPACE,
    });

    expect(preflight.targetHasData).toBe(false);
    expect(preflight.collisionCount).toBe(0);
    expect(preflight.readyForEmptyWorkspaceRestore).toBe(true);
    expect(preflight.sourceWorkspaceDiffers).toBe(true);
    expect(() => assertEmptyWorkspaceRestoreReady(preflight)).not.toThrow();
  });

  it("does not warn about workspace identity when restoring back into the same workspace", () => {
    const backup = createFullWorkspaceBackup({
      snapshot: EMPTY_SNAPSHOT,
      workspaceId: SOURCE_WORKSPACE,
    });
    const preflight = preflightFullWorkspaceRestore(backup, {
      snapshot: EMPTY_SNAPSHOT,
      workspaceId: SOURCE_WORKSPACE,
    });

    expect(preflight.sourceWorkspaceDiffers).toBe(false);
    expect(preflight.warnings).not.toContain("This backup came from a different LifeOS workspace.");
  });

  it("blocks empty-workspace restore when existing data would be overwritten", () => {
    const backup = createFullWorkspaceBackup({
      snapshot: snapshotWithTask("task-1"),
      workspaceId: SOURCE_WORKSPACE,
      notes: [note("note-12345678")],
      personalState: { gym: { version: 1 }, academics: null, preferences: null },
    });
    const preflight = preflightFullWorkspaceRestore(backup, {
      snapshot: snapshotWithTask("task-1"),
      notes: [note("note-12345678")],
      personalState: { gym: { version: 1, history: [] } },
      workspaceId: SOURCE_WORKSPACE,
    });

    expect(preflight.targetHasData).toBe(true);
    expect(preflight.requiresOverwriteConfirmation).toBe(true);
    expect(preflight.collisions.tasks).toEqual(["task-1"]);
    expect(preflight.collisions.notes).toEqual(["note-12345678"]);
    expect(preflight.collisions.personalState).toEqual(["gym"]);
    expect(preflight.collisionCount).toBe(3);
    expect(preflight.readyForEmptyWorkspaceRestore).toBe(false);
    expect(() => assertEmptyWorkspaceRestoreReady(preflight)).toThrow("already contains data");
  });

  it("treats existing personal state as real target data even with an empty core snapshot", () => {
    const backup = createFullWorkspaceBackup({
      snapshot: EMPTY_SNAPSHOT,
      workspaceId: SOURCE_WORKSPACE,
      personalState: { preferences: { timeFormat: "12h" } },
    });
    const preflight = preflightFullWorkspaceRestore(backup, {
      snapshot: EMPTY_SNAPSHOT,
      personalState: { preferences: { timeFormat: "24h" } },
    });

    expect(preflight.targetHasData).toBe(true);
    expect(preflight.collisions.personalState).toEqual(["preferences"]);
  });

  it("blocks a supposedly complete restore when voice audio is missing from the backup", () => {
    const audioNote: LifeNote = {
      ...note(),
      audio: {
        mimeType: "audio/webm",
        durationMs: 20_000,
        byteLength: 42,
        available: true,
      },
    };
    const backup = createFullWorkspaceBackup({
      snapshot: EMPTY_SNAPSHOT,
      workspaceId: SOURCE_WORKSPACE,
      notes: [audioNote],
      missingAudioNoteIds: [audioNote.id],
    });
    const preflight = preflightFullWorkspaceRestore(backup, {
      snapshot: EMPTY_SNAPSHOT,
      notes: [],
    });

    expect(preflight.backupHasMissingAudio).toBe(true);
    expect(preflight.missingAudioNoteIds).toEqual([audioNote.id]);
    expect(preflight.readyForEmptyWorkspaceRestore).toBe(false);
    expect(() => assertEmptyWorkspaceRestoreReady(preflight)).toThrow("missing voice recordings");
  });

  it("reports inferred missing audio when the explicit missing-id list is incomplete", () => {
    const audioNote: LifeNote = {
      ...note(),
      audio: {
        mimeType: "audio/webm",
        durationMs: 20_000,
        byteLength: 42,
        available: true,
      },
    };
    const backup = createFullWorkspaceBackup({
      snapshot: EMPTY_SNAPSHOT,
      workspaceId: SOURCE_WORKSPACE,
      notes: [audioNote],
    });
    const preflight = preflightFullWorkspaceRestore(backup, {
      snapshot: EMPTY_SNAPSHOT,
      notes: [],
    });

    expect(preflight.backupHasMissingAudio).toBe(true);
    expect(preflight.missingAudioNoteIds).toEqual([]);
    expect(preflight.warnings).toContain("1 voice recording is missing from this backup.");
    expect(preflight.warnings).not.toContain("0 voice recordings are missing from this backup.");
  });
});