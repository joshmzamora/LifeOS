import type { LifeOSSnapshot } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import {
  createWorkspaceBackup,
  LIFEOS_BACKUP_FORMAT,
  parseWorkspaceBackup,
} from "./workspace-backup";

const SNAPSHOT: LifeOSSnapshot = {
  schemaVersion: 2,
  events: [],
  tasks: [],
  routines: [],
  workSessions: [{
    id: "session-1",
    taskId: "task-1",
    plannedStart: "2026-08-10T14:00:00.000Z",
    plannedEnd: "2026-08-10T15:00:00.000Z",
    status: "completed",
    actual: { startedAt: "2026-08-10T14:02:00.000Z", completedAt: "2026-08-10T14:48:00.000Z", actualMinutes: 46 },
    createdAt: "2026-08-09T21:00:00.000Z",
    updatedAt: "2026-08-10T14:48:00.000Z",
    planFingerprint: "plan-1",
    planningWindow: { start: "2026-08-10T00:00:00.000Z", end: "2026-08-11T00:00:00.000Z" },
    chunk: { index: 0, count: 1, plannedMinutes: 60 },
    schedulerReason: "Scheduled.",
    provenance: { kind: "scheduler" },
  }],
};
const WORKSPACE_ID = "workspace_12345678901234567890";

describe("workspace backup", () => {
  it("serializes the recovery key with a portable snapshot", () => {
    const backup = createWorkspaceBackup(
      SNAPSHOT,
      WORKSPACE_ID,
      "2026-08-09T21:00:00.000Z",
    );

    expect(backup).toEqual({
      format: LIFEOS_BACKUP_FORMAT,
      version: 2,
      exportedAt: "2026-08-09T21:00:00.000Z",
      workspaceId: WORKSPACE_ID,
      snapshot: SNAPSHOT,
    });
    expect(parseWorkspaceBackup(JSON.stringify(backup))).toEqual(backup);
  });

  it("rejects malformed JSON, unknown versions, and invalid recovery keys", () => {
    expect(() => parseWorkspaceBackup("not-json")).toThrow("not valid JSON");
    expect(() => parseWorkspaceBackup(JSON.stringify({
      format: LIFEOS_BACKUP_FORMAT,
      version: 3,
      exportedAt: "2026-08-09T21:00:00.000Z",
      workspaceId: WORKSPACE_ID,
      snapshot: SNAPSHOT,
    }))).toThrow("not a supported LifeOS workspace backup");
    expect(() => createWorkspaceBackup(SNAPSHOT, "short")).toThrow("recovery key is invalid");
  });

  it("migrates legacy backups to an empty WorkSession collection", () => {
    const legacy = {
      format: LIFEOS_BACKUP_FORMAT,
      version: 1,
      exportedAt: "2026-08-09T21:00:00.000Z",
      workspaceId: WORKSPACE_ID,
      snapshot: { schemaVersion: 1, events: [], tasks: [], routines: [] },
    };
    expect(parseWorkspaceBackup(JSON.stringify(legacy))).toMatchObject({
      version: 2,
      snapshot: { schemaVersion: 2, workSessions: [] },
    });
  });
});
