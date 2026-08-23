import type { LifeOSSnapshot } from "@lifeos/core";
import type { LifeNote } from "@/lib/notes/note-model";
import type {
  FullBackupPersonalStateNamespace,
  LifeOSFullWorkspaceBackup,
} from "./full-workspace-backup";

export interface RestoreCollisionSet {
  events: string[];
  tasks: string[];
  routines: string[];
  workSessions: string[];
  notes: string[];
  personalState: FullBackupPersonalStateNamespace[];
}

export interface RestoreItemCounts {
  events: number;
  tasks: number;
  routines: number;
  workSessions: number;
  notes: number;
  audio: number;
}

export interface FullWorkspaceRestorePreflight {
  sourceWorkspaceId: string;
  targetWorkspaceId?: string;
  sourceWorkspaceDiffers: boolean;
  incoming: RestoreItemCounts;
  existing: RestoreItemCounts;
  targetHasData: boolean;
  collisions: RestoreCollisionSet;
  collisionCount: number;
  requiresOverwriteConfirmation: boolean;
  backupHasMissingAudio: boolean;
  missingAudioNoteIds: string[];
  readyForEmptyWorkspaceRestore: boolean;
  warnings: string[];
}

export interface RestorePreflightTarget {
  snapshot: LifeOSSnapshot;
  notes?: LifeNote[];
  personalState?: Partial<Record<FullBackupPersonalStateNamespace, unknown | null>>;
  workspaceId?: string;
}

const PERSONAL_STATE_NAMESPACES: FullBackupPersonalStateNamespace[] = [
  "gym",
  "academics",
  "preferences",
];

function idCollisions<T extends { id: string }>(incoming: T[], existing: T[]): string[] {
  const existingIds = new Set(existing.map((item) => item.id));
  return incoming
    .map((item) => item.id)
    .filter((id) => existingIds.has(id))
    .sort();
}

function counts(
  snapshot: LifeOSSnapshot,
  notes: LifeNote[],
  audioCount: number,
): RestoreItemCounts {
  return {
    events: snapshot.events.length,
    tasks: snapshot.tasks.length,
    routines: snapshot.routines.length,
    workSessions: snapshot.workSessions.length,
    notes: notes.length,
    audio: audioCount,
  };
}

function hasCountedData(value: RestoreItemCounts): boolean {
  return value.events > 0
    || value.tasks > 0
    || value.routines > 0
    || value.workSessions > 0
    || value.notes > 0
    || value.audio > 0;
}

function hasPersonalState(
  state: Partial<Record<FullBackupPersonalStateNamespace, unknown | null>> | undefined,
): boolean {
  return PERSONAL_STATE_NAMESPACES.some((namespace) => state?.[namespace] != null);
}

function personalStateCollisions(
  backup: LifeOSFullWorkspaceBackup,
  target: RestorePreflightTarget,
): FullBackupPersonalStateNamespace[] {
  return PERSONAL_STATE_NAMESPACES.filter((namespace) =>
    backup.personalState[namespace] != null && target.personalState?.[namespace] != null);
}

export function preflightFullWorkspaceRestore(
  backup: LifeOSFullWorkspaceBackup,
  target: RestorePreflightTarget,
): FullWorkspaceRestorePreflight {
  const existingNotes = target.notes ?? [];
  const incoming = counts(backup.snapshot, backup.notes, backup.audio.length);
  const existing = counts(target.snapshot, existingNotes, 0);
  const collisions: RestoreCollisionSet = {
    events: idCollisions(backup.snapshot.events, target.snapshot.events),
    tasks: idCollisions(backup.snapshot.tasks, target.snapshot.tasks),
    routines: idCollisions(backup.snapshot.routines, target.snapshot.routines),
    workSessions: idCollisions(backup.snapshot.workSessions, target.snapshot.workSessions),
    notes: idCollisions(backup.notes, existingNotes),
    personalState: personalStateCollisions(backup, target),
  };
  const collisionCount = collisions.events.length
    + collisions.tasks.length
    + collisions.routines.length
    + collisions.workSessions.length
    + collisions.notes.length
    + collisions.personalState.length;
  const targetHasData = hasCountedData(existing) || hasPersonalState(target.personalState);
  const inferredMissingAudioCount = Math.max(
    0,
    backup.completeness.audioExpected - backup.completeness.audioIncluded,
  );
  const missingAudioCount = Math.max(
    backup.completeness.missingAudioNoteIds.length,
    inferredMissingAudioCount,
  );
  const backupHasMissingAudio = missingAudioCount > 0;
  const sourceWorkspaceDiffers = Boolean(
    target.workspaceId && target.workspaceId !== backup.workspaceId,
  );
  const warnings: string[] = [];

  if (targetHasData) {
    warnings.push("The target workspace already contains data. Restore must not overwrite it without explicit confirmation.");
  }
  if (collisionCount > 0) {
    warnings.push(`${collisionCount} incoming item${collisionCount === 1 ? "" : "s"} collide with existing IDs or personal state.`);
  }
  if (backupHasMissingAudio) {
    warnings.push(`${missingAudioCount} voice recording${missingAudioCount === 1 ? " is" : "s are"} missing from this backup.`);
  }
  if (sourceWorkspaceDiffers) {
    warnings.push("This backup came from a different LifeOS workspace.");
  }

  return {
    sourceWorkspaceId: backup.workspaceId,
    targetWorkspaceId: target.workspaceId,
    sourceWorkspaceDiffers,
    incoming,
    existing,
    targetHasData,
    collisions,
    collisionCount,
    requiresOverwriteConfirmation: targetHasData,
    backupHasMissingAudio,
    missingAudioNoteIds: [...backup.completeness.missingAudioNoteIds],
    readyForEmptyWorkspaceRestore: !targetHasData && !backupHasMissingAudio,
    warnings,
  };
}

export function assertEmptyWorkspaceRestoreReady(preflight: FullWorkspaceRestorePreflight): void {
  if (preflight.targetHasData) {
    throw new Error("Restore is blocked because the target workspace already contains data.");
  }
  if (preflight.backupHasMissingAudio) {
    throw new Error("Restore is blocked because the backup is missing voice recordings.");
  }
}
