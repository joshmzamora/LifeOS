import type { LifeOSSnapshot } from "@lifeos/core";
import { projectPendingOfflineMutations, type OfflineMutationRecord } from "./offline-mutation-queue";

function compareOfflineMutationOrder(left: OfflineMutationRecord, right: OfflineMutationRecord): number {
  return left.enqueuedAt.localeCompare(right.enqueuedAt) || left.id.localeCompare(right.id);
}

/**
 * snapshotBefore includes every optimistic mutation that existed when a record
 * was queued. If an older mutation later failed, using a newer snapshotBefore
 * would resurrect that rejected change during an undo/discard rollback. Anchor
 * from the earliest failed predecessor (or the mutation being rolled back) and
 * replay only the still-pending records that belong after that clean boundary.
 */
export function projectSnapshotAfterOfflineRollback(
  anchor: OfflineMutationRecord,
  remaining: OfflineMutationRecord[],
): LifeOSSnapshot {
  const basis = remaining
    .filter((record) => record.status === "failed" && compareOfflineMutationOrder(record, anchor) < 0)
    .reduce(
      (earliest, record) => compareOfflineMutationOrder(record, earliest) < 0 ? record : earliest,
      anchor,
    );
  const laterPending = remaining.filter((record) =>
    record.status === "pending" && compareOfflineMutationOrder(record, basis) > 0);
  return projectPendingOfflineMutations(basis.snapshotBefore, laterPending);
}
