"use client";
import { profileStorageEventKey } from "@/lib/storage/profile-storage";

import {
  CalendarSync,
  ExternalLink,
  Inbox as InboxIcon,
  Link2,
  Link2Off,
  Mail,
  Paperclip,
  RefreshCw,
} from "lucide-react";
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
import {
  clearOutlookMailSyncState,
  OUTLOOK_MAIL_UPDATED_EVENT,
  outlookMailUnreadCount,
  readOutlookMailSyncState,
  syncOutlookInboxMail,
  type OutlookMailMessage,
  type OutlookMailSyncState,
} from "@/lib/integrations/outlook/outlook-mail";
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

function mailSyncState(): OutlookMailSyncState | null {
  if (typeof window === "undefined") return null;
  return readOutlookMailSyncState();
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

function formatMailTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const now = new Date();
  const sameDay = date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate();
  return sameDay
    ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function mailPermissionMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "Outlook email sync failed.";
  if (/consent|permission|privilege|authorization|access denied|forbidden/i.test(message)) {
    return "Outlook email needs one-time basic mail approval. Choose Update access, approve Microsoft, then sync again.";
  }
  return message;
}

function senderLabel(message: OutlookMailMessage): string {
  return message.senderName || message.senderAddress || "Unknown sender";
}

function OutlookSettingsPanel() {
  const [connection, setConnection] = useState<OutlookConnectionState>(connectionState);
  const [summary, setSummary] = useState<OutlookSyncSummary | null>(syncSummary);
  const [mailState, setMailState] = useState<OutlookMailSyncState | null>(mailSyncState);
  const [message, setMessage] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [syncingCalendar, setSyncingCalendar] = useState(false);
  const [syncingMail, setSyncingMail] = useState(false);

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

  const syncCalendar = useCallback(async () => {
    if (syncingCalendar) return;
    setSyncingCalendar(true);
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

        setMessage(`Syncing Outlook calendar ${index + 1} of ${candidates.length}…`);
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
          ? `Calendar synced with ${failed} item${failed === 1 ? "" : "s"} that could not be updated.`
          : `Calendar synced. ${created} added, ${updated} updated, ${unchanged} already current.`,
      );
      if (created > 0 || updated > 0) window.dispatchEvent(new Event("pageshow"));
    } catch (error) {
      setConnection(connectionState());
      setMessage(error instanceof Error ? error.message : "Outlook calendar sync failed.");
    } finally {
      setSyncingCalendar(false);
    }
  }, [syncingCalendar]);

  const syncMail = useCallback(async () => {
    if (syncingMail) return;
    setSyncingMail(true);
    setMessage("Reading recent Outlook inbox mail…");
    try {
      const next = await syncOutlookInboxMail();
      setMailState(next);
      setConnection(connectionState());
      const unread = outlookMailUnreadCount(next);
      setMessage(`Email synced. ${next.messages.length} recent message${next.messages.length === 1 ? "" : "s"}, ${unread} unread.`);
    } catch (error) {
      setConnection(connectionState());
      setMessage(mailPermissionMessage(error));
    } finally {
      setSyncingMail(false);
    }
  }, [syncingMail]);

  return (
    <section className={styles.panel} aria-labelledby="outlook-integration-title">
      <div className={styles.topRow}>
        <div className={styles.heading}>
          <span className={styles.mark} aria-hidden="true"><Mail size={16} /></span>
          <div>
            <p className={styles.eyebrow}>Microsoft integration</p>
            <h2 id="outlook-integration-title">Microsoft Outlook</h2>
            <p>Keep LifeOS aware of your calendar commitments and recent inbox without giving it permission to send or delete mail.</p>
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
        <>
          <div className={styles.serviceRow}>
            <div className={styles.serviceCopy}>
              <span className={styles.serviceIcon} aria-hidden="true"><CalendarSync size={15} /></span>
              <div>
                <strong>Calendar</strong>
                <p>Read-only calendar sync. Outlook events become fixed LifeOS commitments through the normal proposal/apply boundary.</p>
                {summary && (
                  <small>
                    Last sync {formatSyncTime(summary.syncedAt)} · {summary.created} added · {summary.updated} updated · {summary.unchanged} current
                  </small>
                )}
              </div>
            </div>
            <div className={styles.actions}>
              <button type="button" className={styles.primary} onClick={() => void syncCalendar()} disabled={syncingCalendar || syncingMail}>
                <RefreshCw aria-hidden="true" size={14} className={syncingCalendar ? styles.spin : undefined} />
                {syncingCalendar ? "Syncing" : "Sync calendar"}
              </button>
            </div>
          </div>

          <div className={styles.serviceRow}>
            <div className={styles.serviceCopy}>
              <span className={styles.serviceIcon} aria-hidden="true"><InboxIcon size={15} /></span>
              <div>
                <strong>Email</strong>
                <p>Syncs only recent Inbox metadata: sender, subject, received time, read state, importance, attachment presence, and Outlook link. Message bodies and attachments are not read.</p>
                {mailState && (
                  <small>
                    Last sync {formatSyncTime(mailState.syncedAt)} · {mailState.messages.length} recent · {outlookMailUnreadCount(mailState)} unread
                  </small>
                )}
              </div>
            </div>
            <div className={styles.actions}>
              <button type="button" className={styles.primary} onClick={() => void syncMail()} disabled={syncingCalendar || syncingMail}>
                <RefreshCw aria-hidden="true" size={14} className={syncingMail ? styles.spin : undefined} />
                {syncingMail ? "Syncing" : "Sync email"}
              </button>
              <button type="button" onClick={() => void connect()} disabled={connecting || syncingCalendar || syncingMail}>
                <Link2 aria-hidden="true" size={14} /> {connecting ? "Opening…" : "Update access"}
              </button>
            </div>
          </div>

          <div className={styles.disconnectRow}>
            <p>Microsoft access is read-only. Disconnecting removes the local Microsoft session and cached email; imported LifeOS calendar events stay in place.</p>
            <button
              type="button"
              onClick={() => {
                disconnectOutlook();
                clearOutlookMailSyncState();
                setMailState(null);
                setConnection(connectionState());
                setMessage("Outlook disconnected. Existing LifeOS calendar events were left in place and cached email was cleared.");
              }}
              disabled={syncingCalendar || syncingMail}
            >
              <Link2Off aria-hidden="true" size={14} /> Disconnect Outlook
            </button>
          </div>
        </>
      ) : (
        <div className={styles.connectRow}>
          <div>
            <strong>Connect a Microsoft account</strong>
            <p>Works with Microsoft 365 work/school accounts and personal Outlook accounts. LifeOS requests read-only calendar access plus basic email metadata only.</p>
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

function MailRow({ message }: { message: OutlookMailMessage }) {
  const content = (
    <>
      <span className={styles.mailUnread} data-unread={!message.isRead} aria-hidden="true" />
      <span className={styles.mailSender}>{senderLabel(message)}</span>
      <span className={styles.mailSubject}>{message.subject}</span>
      <span className={styles.mailMeta}>
        {message.importance === "high" && <em>High</em>}
        {message.hasAttachments && <Paperclip aria-label="Has attachment" size={12} />}
        <time dateTime={message.receivedAt}>{formatMailTime(message.receivedAt)}</time>
        {message.webLink && <ExternalLink aria-hidden="true" size={11} />}
      </span>
    </>
  );

  return message.webLink ? (
    <a className={styles.mailRow} data-unread={!message.isRead} href={message.webLink} target="_blank" rel="noreferrer">
      {content}
    </a>
  ) : (
    <div className={styles.mailRow} data-unread={!message.isRead}>{content}</div>
  );
}

function OutlookMailInboxPanel() {
  const [connection, setConnection] = useState<OutlookConnectionState>(connectionState);
  const [state, setState] = useState<OutlookMailSyncState | null>(mailSyncState);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => {
      setConnection(connectionState());
      setState(mailSyncState());
    };
    const onStorage = (event: StorageEvent) => {
      if (profileStorageEventKey(event.key)?.startsWith("lifeos.outlook.")) refresh();
    };
    window.addEventListener(OUTLOOK_MAIL_UPDATED_EVENT, refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(OUTLOOK_MAIL_UPDATED_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const sync = useCallback(async () => {
    if (syncing) return;
    setSyncing(true);
    setError(null);
    try {
      const next = await syncOutlookInboxMail();
      setState(next);
      setConnection(connectionState());
    } catch (syncError) {
      setError(mailPermissionMessage(syncError));
    } finally {
      setSyncing(false);
    }
  }, [syncing]);

  if (!connection.connected && !state) return null;
  const messages = state?.messages.slice(0, 12) ?? [];
  const unread = outlookMailUnreadCount(state);

  return (
    <section className={styles.mailInbox} aria-labelledby="outlook-mail-inbox-title">
      <div className={styles.mailInboxHeader}>
        <div>
          <p className={styles.eyebrow}>Outlook</p>
          <h2 id="outlook-mail-inbox-title">Recent email</h2>
          <span>
            {state
              ? `${unread} unread · synced ${formatSyncTime(state.syncedAt)}`
              : "No email synced on this device yet"}
          </span>
        </div>
        <div className={styles.mailInboxActions}>
          <button type="button" onClick={() => void sync()} disabled={!connection.connected || syncing}>
            <RefreshCw aria-hidden="true" size={13} className={syncing ? styles.spin : undefined} />
            {syncing ? "Syncing" : "Sync"}
          </button>
          {connection.connected && (
            <button type="button" onClick={() => void beginOutlookAuthorization()}>
              <Link2 aria-hidden="true" size={13} /> Access
            </button>
          )}
        </div>
      </div>

      {error && <p className={styles.mailError} role="status">{error}</p>}
      {messages.length > 0 ? (
        <div className={styles.mailList}>
          {messages.map((mail) => <MailRow key={mail.id} message={mail} />)}
        </div>
      ) : (
        <div className={styles.mailEmpty}>
          <InboxIcon aria-hidden="true" size={20} />
          <p>{connection.connected ? "Sync to pull your latest Inbox headers into LifeOS." : "Reconnect Outlook in Settings to refresh email."}</p>
        </div>
      )}
      <p className={styles.mailPrivacy}>LifeOS stores only this basic mail index in the browser. Email bodies and attachments stay in Outlook.</p>
    </section>
  );
}

export function OutlookCalendarIntegration() {
  const [settingsHost, setSettingsHost] = useState<HTMLElement | null>(null);
  const [inboxHost, setInboxHost] = useState<HTMLElement | null>(null);
  const [oauthMessage, setOauthMessage] = useState<string | null>(null);

  useEffect(() => {
    let frame = 0;
    const syncHosts = () => {
      frame = 0;
      const nextSettings = document.querySelector<HTMLElement>(".settings-view");
      const nextInbox = document.querySelector<HTMLElement>(".inbox-view");
      setSettingsHost((current) => current === nextSettings ? current : nextSettings);
      setInboxHost((current) => current === nextInbox ? current : nextInbox);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(syncHosts);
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
        if (completed) setOauthMessage("Outlook connected. Calendar and read-only email access are ready to sync.");
      })
      .catch((error) => {
        setOauthMessage(error instanceof Error ? error.message : "Microsoft sign-in could not be completed.");
      });
  }, []);

  return (
    <>
      {settingsHost && createPortal(<OutlookSettingsPanel />, settingsHost)}
      {inboxHost && createPortal(<OutlookMailInboxPanel />, inboxHost)}
      {oauthMessage && (
        <div className={styles.toast} role="status">
          <span>{oauthMessage}</span>
          <button type="button" onClick={() => setOauthMessage(null)} aria-label="Dismiss Outlook status">×</button>
        </div>
      )}
    </>
  );
}