import type { LifeOSSnapshot } from "@lifeos/core";
import { projectPendingOfflineMutations, type OfflineMutationRecord } from "./offline-mutation-queue";

function compareOfflineMutationOrder(left: OfflineMutationRecord, right: OfflineMutationRecord): number {
  return left.enqueuedAt.localeCompare(right.enqueuedAt) || left.id.localeCompare(right.id);
}

/**
 * A mutation's snapshotBefore already contains every optimistic mutation that
 * was queued before it. When rolling that mutation back, replaying older queue
 * entries would apply those changes twice. Only still-pending entries queued
 * after the rollback anchor belong on top of snapshotBefore.
 */
export function projectSnapshotAfterOfflineRollback(
  snapshotBefore: LifeOSSnapshot,
  anchor: OfflineMutationRecord,
  remaining: OfflineMutationRecord[],
): LifeOSSnapshot {
  const later = remaining.filter((record) =>
    record.status === "pending" && compareOfflineMutationOrder(record, anchor) > 0);
  return projectPendingOfflineMutations(snapshotBefore, later);
}
