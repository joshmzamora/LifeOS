"use client";

import { CalendarSync, Link2, Link2Off, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { requestApplyLifeChangeProposal, requestLifeChangeProposal } from "@/lib/commands/life-change-client";
import {
  beginOutlookAuthorization,
  completeOutlookAuthorization,
  disconnectOutlook,
  fetchOutlookCalendarEvents,
  getOutlookConnectionState,
  outlookEventIsCurrent,
  outlookExternalIdFromEvent,
  outlookIntegrationCommand,
  readOutlookSyncSummary,
  saveOutlookSyncSummary,
  type OutlookConnectionState,
  type OutlookSyncSummary,
} from "@/lib/integrations/outlook/outlook";
import { WorkerLifeOSRepository } from "@/lib/storage/worker-repository";
import styles from "./outlook-calendar-integration.module.css";

function connectionState(): OutlookConnectionState {
  if (typeof window === "undefined") return { configured: false, connected: false };
  return getOutlookConnectionState();
}

function syncSummary(): OutlookSyncSummary | null {
  if (typeof window === "undefined") return null;
  return readOutlookSyncSummary();
}

function formatSyncTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Unknown";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function OutlookSettingsPanel() {
  const [connection, setConnection] = useState<OutlookConnectionState>(connectionState);
  const [summary, setSummary] = useState<OutlookSyncSummary | null>(syncSummary);
  const [message, setMessage] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const status = useMemo(() => {
    if (!connection.configured) return "Needs Microsoft app ID";
    if (!connection.connected) return "Not connected";
    return connection.accountLabel || "Connected";
  }, [connection]);

  const connect = useCallback(async () => {
    setConnecting(true);
    setMessage(null);
    try {
      await beginOutlookAuthorization();
    } catch (error) {
      setConnecting(false);
      setMessage(error instanceof Error ? error.message : "Outlook could not be connected.");
    }
  }, []);

  const sync = useCallback(async () => {
    if (syncing) return;
    setSyncing(true);
    setMessage("Reading your Outlook calendars…");
    try {
      const candidates = await fetchOutlookCalendarEvents();
      const repository = new WorkerLifeOSRepository();
      const snapshot = await repository.getSnapshot();
      const existingByExternalId = new Map(
        snapshot.events.flatMap((event) => {
          const externalId = outlookExternalIdFromEvent(event);
          return externalId ? [[externalId, event] as const] : [];
        }),
      );

      let created = 0;
      let updated = 0;
      let unchanged = 0;
      let failed = 0;

      for (let index = 0; index < candidates.length; index += 1) {
        const candidate = candidates[index];
        const existing = existingByExternalId.get(candidate.externalId);
        if (existing && outlookEventIsCurrent(existing, candidate)) {
          unchanged += 1;
          continue;
        }

        setMessage(`Syncing Outlook ${index + 1} of ${candidates.length}…`);
        try {
          const proposal = await requestLifeChangeProposal(outlookIntegrationCommand(candidate, existing));
          await requestApplyLifeChangeProposal(proposal.id);
          if (existing) updated += 1;
          else created += 1;
        } catch {
          failed += 1;
        }
      }

      const nextSummary: OutlookSyncSummary = {
        syncedAt: new Date().toISOString(),
        calendars: new Set(candidates.map((event) => event.calendarId)).size,
        created,
        updated,
        unchanged,
        failed,
      };
      saveOutlookSyncSummary(nextSummary);
      setSummary(nextSummary);
      setConnection(connectionState());
      setMessage(
        failed > 0
          ? `Outlook synced with ${failed} item${failed === 1 ? "" : "s"} that could not be updated.`
          : `Outlook synced. ${created} added, ${updated} updated, ${unchanged} already current.`,
      );
      if (created > 0 || updated > 0) {
        window.dispatchEvent(new Event("pageshow"));
      }
    } catch (error) {
      setConnection(connectionState());
      setMessage(error instanceof Error ? error.message : "Outlook sync failed.");
    } finally {
      setSyncing(false);
    }
  }, [syncing]);

  return (
    <section className={styles.panel} aria-labelledby="outlook-calendar-title">
      <div className={styles.topRow}>
        <div className={styles.heading}>
          <span className={styles.mark} aria-hidden="true"><CalendarSync size={16} /></span>
          <div>
            <p className={styles.eyebrow}>Calendar integration</p>
            <h2 id="outlook-calendar-title">Outlook Calendar</h2>
            <p>Pull your Microsoft calendars into LifeOS as fixed events so planning works around your real commitments.</p>
          </div>
        </div>
        <span className={styles.status} data-connected={connection.connected}>{status}</span>
      </div>

      {!connection.configured ? (
        <div className={styles.notice}>
          <strong>One deployment setting is required.</strong>
          <p>
            Add <code>NEXT_PUBLIC_MICROSOFT_CLIENT_ID</code> to the LifeOS build environment, using a Microsoft Entra SPA registration whose redirect URI is this LifeOS origin.
          </p>
        </div>
      ) : connection.connected ? (
        <div className={styles.connectedRow}>
          <div>
            <strong>Read-only Outlook connection</strong>
            <p>
              Sync reads your Outlook calendars with Calendars.ReadBasic. LifeOS does not send events back to Outlook, and Outlook deletions are not removed automatically.
            </p>
            {summary && (
              <small>
                Last sync {formatSyncTime(summary.syncedAt)} · {summary.created} added · {summary.updated} updated · {summary.unchanged} current
              </small>
            )}
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.primary} onClick={() => void sync()} disabled={syncing}>
              <RefreshCw aria-hidden="true" size={14} className={syncing ? styles.spin : undefined} />
              {syncing ? "Syncing" : "Sync now"}
            </button>
            <button
              type="button"
              onClick={() => {
                disconnectOutlook();
                setConnection(connectionState());
                setMessage("Outlook disconnected. Existing LifeOS events were left in place.");
              }}
              disabled={syncing}
            >
              <Link2Off aria-hidden="true" size={14} /> Disconnect
            </button>
          </div>
        </div>
      ) : (
        <div className={styles.connectRow}>
          <div>
            <strong>Connect a Microsoft account</strong>
            <p>Works with Microsoft 365 work/school accounts and personal Outlook accounts. LifeOS requests calendar read access only.</p>
          </div>
          <button type="button" className={styles.primary} onClick={() => void connect()} disabled={connecting}>
            <Link2 aria-hidden="true" size={14} /> {connecting ? "Opening Microsoft…" : "Connect Outlook"}
          </button>
        </div>
      )}

      {message && <p className={styles.message} role="status">{message}</p>}
    </section>
  );
}

export function OutlookCalendarIntegration() {
  const [settingsHost, setSettingsHost] = useState<HTMLElement | null>(null);
  const [oauthMessage, setOauthMessage] = useState<string | null>(null);

  useEffect(() => {
    let frame = 0;
    const syncHost = () => {
      frame = 0;
      const next = document.querySelector<HTMLElement>(".settings-view");
      setSettingsHost((current) => current === next ? current : next);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(syncHost);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    schedule();
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    void completeOutlookAuthorization()
      .then((completed) => {
        if (completed) setOauthMessage("Outlook connected. Open Settings to run your first sync.");
      })
      .catch((error) => {
        setOauthMessage(error instanceof Error ? error.message : "Microsoft sign-in could not be completed.");
      });
  }, []);

  return (
    <>
      {settingsHost && createPortal(<OutlookSettingsPanel />, settingsHost)}
      {oauthMessage && (
        <div className={styles.toast} role="status">
          <span>{oauthMessage}</span>
          <button type="button" onClick={() => setOauthMessage(null)} aria-label="Dismiss Outlook status">×</button>
        </div>
      )}
    </>
  );
}
