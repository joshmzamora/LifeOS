import type { LifeOSSnapshot } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import {
  createWorkspaceBackup,
  LIFEOS_BACKUP_FORMAT,
  parseWorkspaceBackup,
} from "./workspace-backup";

const SNAPSHOT: LifeOSSnapshot = {
  schemaVersion: 1,
  events: [],
  tasks: [],
  routines: [],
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
      version: 1,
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
      version: 2,
      exportedAt: "2026-08-09T21:00:00.000Z",
      workspaceId: WORKSPACE_ID,
      snapshot: SNAPSHOT,
    }))).toThrow("not a supported LifeOS workspace backup");
    expect(() => createWorkspaceBackup(SNAPSHOT, "short")).toThrow("recovery key is invalid");
  });
});
