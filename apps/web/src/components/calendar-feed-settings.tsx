"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { Check, Copy, ExternalLink, Link2, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { getWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";
import { OutlookIcsImport } from "./outlook-ics-import";
import { calendarFeedSettingsStyles as styles } from "@/components/lifeos-style-classes";

interface DisabledCalendarFeed {
  enabled: false;
}

interface EnabledCalendarFeed {
  enabled: true;
  token: string;
  profileLabel: string;
  updatedAt: string;
}

type CalendarFeedState = DisabledCalendarFeed | EnabledCalendarFeed;

async function calendarFeedRequest(
  method: "GET" | "POST" | "DELETE",
  body?: { profileLabel: string; regenerate?: boolean },
): Promise<CalendarFeedState> {
  const response = await fetch("/api/calendar-feed", {
    method,
    cache: "no-store",
    headers: {
      [WORKSPACE_HEADER]: getWorkspaceId(),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json() as CalendarFeedState & { error?: string };
  if (!response.ok) throw new Error(payload.error || "Calendar link could not be updated.");
  return payload;
}

function currentProfileLabel(): string {
  try {
    return resolvePersonalProfile(profileLocalStorage())?.label || "LifeOS";
  } catch {
    return "LifeOS";
  }
}

export function CalendarFeedSettings() {
  const [feed, setFeed] = useState<CalendarFeedState>({ enabled: false });
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const copyBridgeKey = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(getWorkspaceId());
      setMessage("Workspace key copied. Keep it private: it allows access to your LifeOS workspace.");
    } catch {
      setMessage("Could not copy the workspace key. Check clipboard permissions and try again.");
    }
  }, []);

  const feedUrl = useMemo(() => {
    if (!feed.enabled || typeof window === "undefined") return "";
    return `${window.location.origin}/calendar/${feed.token}.ics`;
  }, [feed]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setFeed(await calendarFeedRequest("GET"));
      setMessage(null);
      setLoadFailed(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Calendar link could not be loaded.");
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => void refresh());
    return () => window.cancelAnimationFrame(frame);
  }, [refresh]);

  // The change may have been saved even though its reply failed.
  const showSavedLink = useCallback(async () => {
    try {
      setFeed(await calendarFeedRequest("GET"));
    } catch {
      // Keep the last known link with the error message.
    }
  }, []);

  const enable = useCallback(async (regenerate = false) => {
    if (busy) return;
    setBusy(true);
    setCopied(false);
    setMessage(null);
    try {
      const next = await calendarFeedRequest("POST", {
        profileLabel: currentProfileLabel(),
        regenerate,
      });
      setFeed(next);
      setMessage(regenerate ? "New private calendar link created. The old link no longer works." : "Calendar link is ready for Outlook.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Calendar link could not be created.");
      await showSavedLink();
    } finally {
      setBusy(false);
    }
  }, [busy, showSavedLink]);

  const copy = useCallback(async () => {
    if (!feedUrl) return;
    try {
      await navigator.clipboard.writeText(feedUrl);
      setCopied(true);
      setMessage("Copied. In Outlook, choose Add calendar → Subscribe from web and paste this link.");
    } catch {
      setMessage("Copy was blocked by the browser. Select the link below and copy it manually.");
    }
  }, [feedUrl]);

  const disable = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setCopied(false);
    setMessage(null);
    try {
      setFeed(await calendarFeedRequest("DELETE"));
      setMessage("Calendar link disabled. Existing Outlook copies may remain visible, but this feed will no longer update.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Calendar link could not be disabled.");
      await showSavedLink();
    } finally {
      setBusy(false);
    }
  }, [busy, showSavedLink]);

  if (loading) {
    return (
      <>
        <OutlookIcsImport />
        <div className={`lifeos-panel ${styles.card}`}><span className={styles.loading}>Loading calendar link…</span></div>
      </>
    );
  }

  return (
    <>
      <OutlookIcsImport />
      <div className={`lifeos-panel ${styles.card}`}>
        <div className={styles.heading}>
          <div className={styles.icon} aria-hidden="true"><Link2 size={16} /></div>
          <div><strong>Canvas sync</strong><p>Copy your private workspace key to pair the Canvas bridge on your computer. Anyone with the key can access your workspace.</p></div>
        </div>
        <div className={styles.actions}>
          <button type="button" onClick={() => void copyBridgeKey()}><Copy size={15} aria-hidden="true" /> Copy private workspace key</button>
        </div>
      </div>
      <div className={`lifeos-panel ${styles.card}`}>
        <div className={styles.heading}>
          <div className={styles.icon} aria-hidden="true"><Link2 size={16} /></div>
          <div>
            <strong>Outlook calendar subscription</strong>
            <p>
              One private <code>.ics</code> link for the same events you see in LifeOS. Outlook can subscribe to it and receive calendar changes automatically.
            </p>
          </div>
        </div>

        {loadFailed ? (
          <div className={styles.enableRow} role="alert">
            <p>{message ?? "Calendar link status is unavailable."} Your existing link may still be active.</p>
            <button type="button" className={`lifeos-action ${styles.primary}`} onClick={() => void refresh()}>
              <RefreshCw size={15} aria-hidden="true" /> Retry status
            </button>
          </div>
        ) : feed.enabled ? (
          <>
            <div className={styles.linkRow}>
              <input className="lifeos-field" aria-label="LifeOS ICS subscription link" readOnly value={feedUrl} onFocus={(event) => event.currentTarget.select()} />
              <button type="button" className={`lifeos-action ${styles.primary}`} onClick={() => void copy()}>
                {copied ? <Check aria-hidden="true" size={15} /> : <Copy aria-hidden="true" size={15} />}
                {copied ? "Copied" : "Copy link"}
              </button>
              <a href={feedUrl} target="_blank" rel="noreferrer" aria-label="Open LifeOS ICS feed">
                <ExternalLink aria-hidden="true" size={15} /> Open
              </a>
            </div>
            <p className={styles.help}>
              Outlook: <strong>Add calendar</strong> → <strong>Subscribe from web</strong> → paste the link. Keep it private; anyone with this URL can read the calendar feed.
            </p>
            <div className={styles.actions}>
              <button type="button" onClick={() => void enable(true)} disabled={busy}>
                <RefreshCw aria-hidden="true" size={14} /> {busy ? "Updating…" : "Regenerate link"}
              </button>
              <button type="button" className={styles.danger} onClick={() => void disable()} disabled={busy}>
                <Trash2 aria-hidden="true" size={14} /> Disable link
              </button>
            </div>
          </>
        ) : (
          <div className={styles.enableRow}>
            <p>Create a private subscription URL, then paste it into Outlook once.</p>
            <button type="button" className={`lifeos-action ${styles.primary}`} onClick={() => void enable(false)} disabled={busy}>
              <Link2 aria-hidden="true" size={15} /> {busy ? "Creating…" : "Create .ics link"}
            </button>
          </div>
        )}

        {message && !loadFailed && <p className={styles.message} role="status">{message}</p>}
      </div>
    </>
  );
}
