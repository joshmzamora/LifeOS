"use client";

import { RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  OFFLINE_MUTATION_DISCARD_FAILED_EVENT,
  OFFLINE_MUTATION_RETRY_EVENT,
  OFFLINE_MUTATION_STATUS_EVENT,
  offlineMutationStatusDetail,
  type OfflineMutationStatusDetail,
} from "@/lib/offline/offline-mutation-events";
import { readOfflineMutations } from "@/lib/storage/indexed-db-snapshot-cache";
import { getWorkspaceId } from "@/lib/storage/workspace";
import styles from "./offline-mutation-status.module.css";

const EMPTY_STATUS: OfflineMutationStatusDetail = {
  pendingCount: 0,
  failedCount: 0,
  syncing: false,
};

export function OfflineMutationStatus() {
  const [status, setStatus] = useState<OfflineMutationStatusDetail>(EMPTY_STATUS);

  useEffect(() => {
    let active = true;
    void readOfflineMutations(getWorkspaceId())
      .then((records) => {
        if (active) setStatus(offlineMutationStatusDetail(records, false));
      })
      .catch(() => undefined);

    const receive: EventListener = (event) => {
      const detail = (event as CustomEvent<OfflineMutationStatusDetail>).detail;
      if (detail) setStatus(detail);
    };
    window.addEventListener(OFFLINE_MUTATION_STATUS_EVENT, receive);
    return () => {
      active = false;
      window.removeEventListener(OFFLINE_MUTATION_STATUS_EVENT, receive);
    };
  }, []);

  if (!status.syncing && status.pendingCount === 0 && status.failedCount === 0) return null;

  const pendingLabel = `${status.pendingCount} saved change${status.pendingCount === 1 ? "" : "s"}`;
  const failedLabel = `${status.failedCount} saved change${status.failedCount === 1 ? "" : "s"}`;
  const message = status.failedCount > 0
    ? `${failedLabel} couldn’t sync. ${status.failedMessage ?? "LifeOS kept the change on this device."}`
    : status.syncing
      ? `Syncing ${pendingLabel}…`
      : `${pendingLabel} waiting to sync. LifeOS will retry automatically when the connection is ready.`;

  return (
    <div className={styles.status} role={status.failedCount > 0 ? "alert" : "status"} aria-live="polite">
      <div>
        <strong>{status.failedCount > 0 ? "Sync needs attention" : status.syncing ? "Syncing changes" : "Saved offline"}</strong>
        <span>{message}</span>
      </div>
      {status.failedCount > 0 && (
        <div className={styles.actions}>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event(OFFLINE_MUTATION_RETRY_EVENT))}
            disabled={status.syncing}
          >
            <RefreshCw aria-hidden="true" size={14} /> Retry
          </button>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event(OFFLINE_MUTATION_DISCARD_FAILED_EVENT))}
            disabled={status.syncing}
          >
            <Trash2 aria-hidden="true" size={14} /> Discard
          </button>
        </div>
      )}
    </div>
  );
}
