import { normalizeLifeOSSnapshot, type LifeOSSnapshot } from "@lifeos/core";
import { WORKSPACE_ID_PATTERN } from "./workspace";

export const LIFEOS_BACKUP_FORMAT = "lifeos-workspace-backup";
export const LIFEOS_BACKUP_VERSION = 2;

export interface LifeOSWorkspaceBackup {
  format: typeof LIFEOS_BACKUP_FORMAT;
  version: typeof LIFEOS_BACKUP_VERSION;
  exportedAt: string;
  workspaceId: string;
  snapshot: LifeOSSnapshot;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isSnapshot(value: unknown): value is LifeOSSnapshot {
  if (!isRecord(value)) return false;
  return (
    (value.schemaVersion === 1 || value.schemaVersion === 2) &&
    Array.isArray(value.events) &&
    Array.isArray(value.tasks) &&
    Array.isArray(value.routines) &&
    (value.workSessions === undefined || Array.isArray(value.workSessions))
  );
}

export function createWorkspaceBackup(
  snapshot: LifeOSSnapshot,
  workspaceId: string,
  exportedAt = new Date().toISOString(),
): LifeOSWorkspaceBackup {
  if (!WORKSPACE_ID_PATTERN.test(workspaceId)) {
    throw new Error("Workspace recovery key is invalid.");
  }
  return {
    format: LIFEOS_BACKUP_FORMAT,
    version: LIFEOS_BACKUP_VERSION,
    exportedAt,
    workspaceId,
    snapshot,
  };
}

export function parseWorkspaceBackup(serialized: string): LifeOSWorkspaceBackup {
  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw new Error("This file is not valid JSON.");
  }

  if (
    !isRecord(value) ||
    value.format !== LIFEOS_BACKUP_FORMAT ||
    (value.version !== 1 && value.version !== LIFEOS_BACKUP_VERSION) ||
    typeof value.exportedAt !== "string" ||
    typeof value.workspaceId !== "string" ||
    !WORKSPACE_ID_PATTERN.test(value.workspaceId) ||
    !isSnapshot(value.snapshot)
  ) {
    throw new Error("This is not a supported LifeOS workspace backup.");
  }

  const parsed = value as unknown as LifeOSWorkspaceBackup;
  return {
    ...parsed,
    version: LIFEOS_BACKUP_VERSION,
    snapshot: normalizeLifeOSSnapshot(parsed.snapshot),
  };
}

export function downloadWorkspaceBackup(backup: LifeOSWorkspaceBackup): void {
  const date = backup.exportedAt.slice(0, 10);
  const blob = new Blob([`${JSON.stringify(backup, null, 2)}\n`], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `lifeos-backup-${date}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}
