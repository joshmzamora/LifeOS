import type { OfflineMutationRecord } from "./offline-mutation-queue";

export const OFFLINE_MUTATION_STATUS_EVENT = "lifeos-offline-mutation-status";
export const OFFLINE_MUTATION_RETRY_EVENT = "lifeos-offline-mutation-retry";
export const OFFLINE_MUTATION_DISCARD_FAILED_EVENT = "lifeos-offline-mutation-discard-failed";

export interface OfflineMutationStatusDetail {
  pendingCount: number;
  failedCount: number;
  syncing: boolean;
  failedMessage?: string;
}

export function offlineMutationStatusDetail(
  records: OfflineMutationRecord[],
  syncing: boolean,
): OfflineMutationStatusDetail {
  const pending = records.filter((item) => item.status === "pending");
  const failed = records.filter((item) => item.status === "failed");
  return {
    pendingCount: pending.length,
    failedCount: failed.length,
    syncing,
    failedMessage: failed[0]?.lastError,
  };
}

export function publishOfflineMutationStatus(
  records: OfflineMutationRecord[],
  syncing: boolean,
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<OfflineMutationStatusDetail>(
    OFFLINE_MUTATION_STATUS_EVENT,
    { detail: offlineMutationStatusDetail(records, syncing) },
  ));
}
