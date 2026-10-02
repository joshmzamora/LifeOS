"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { CalendarDays, Check, Copy, Link2, RefreshCw, Unlink, UserRound, X } from "lucide-react";
import { useEffect, useState } from "react";
import { resolvePersonalProfile, setPersonalProfileOverride } from "@/lib/personalization/personal-profile";
import { getWorkspaceId, setWorkspaceId, WORKSPACE_HEADER, WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace";
import { releaseProfilePushSubscription } from "@/lib/notifications/notification-client";
import styles from "./mobile-profiles-surface.module.css";

type ProfileId = "josh" | "joel" | "arav";

interface CalendarFeedStatus {
  enabled: boolean;
  token?: string;
  profileLabel?: string;
  updatedAt?: string;
}

const PROFILES: Array<{ id: ProfileId; label: string; initial: string }> = [
  { id: "josh", label: "Josh", initial: "J" },
  { id: "joel", label: "Joel", initial: "J" },
  { id: "arav", label: "Arav", initial: "A" },
];

function workspaceKey(profileId: ProfileId): string {
  return `lifeos.profile-workspace.${profileId}.v1`;
}

function currentProfileId(): ProfileId {
  try {
    const profileId = resolvePersonalProfile(profileLocalStorage())?.id;
    return profileId === "joel" || profileId === "arav" ? profileId : "josh";
  } catch {
    return "josh";
  }
}

function rememberCurrentWorkspace(profileId: ProfileId): void {
  try {
    const key = workspaceKey(profileId);
    const existing = profileLocalStorage().getItem(key);
    if (existing && WORKSPACE_ID_PATTERN.test(existing)) return;
    profileLocalStorage().setItem(key, getWorkspaceId());
  } catch {
    // Switching still works in normal browser storage environments.
  }
}

function storedWorkspace(profileId: ProfileId): string | null {
  try {
    const stored = profileLocalStorage().getItem(workspaceKey(profileId));
    return stored && WORKSPACE_ID_PATTERN.test(stored) ? stored : null;
  } catch {
    return null;
  }
}

function workspaceFor(profileId: ProfileId): string {
  const existing = storedWorkspace(profileId);
  if (existing) return existing;
  try {
    const created = crypto.randomUUID();
    profileLocalStorage().setItem(workspaceKey(profileId), created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

function feedUrl(status: CalendarFeedStatus | undefined): string | null {
  if (!status?.enabled || !status.token || typeof window === "undefined") return null;
  return `${window.location.origin}/calendar/${status.token}.ics`;
}

async function requestCalendarFeed(
  profileId: ProfileId,
  method: "GET" | "POST" | "DELETE",
  profileLabel?: string,
  regenerate = false,
): Promise<CalendarFeedStatus> {
  const workspaceId = storedWorkspace(profileId);
  if (!workspaceId) throw new Error("Open this profile once before creating its calendar link.");
  const response = await fetch("/api/calendar-feed", {
    method,
    cache: "no-store",
    headers: {
      [WORKSPACE_HEADER]: workspaceId,
      ...(method === "POST" ? { "content-type": "application/json" } : {}),
    },
    ...(method === "POST"
      ? { body: JSON.stringify({ profileLabel, regenerate }) }
      : {}),
  });
  const body = await response.json() as CalendarFeedStatus & { error?: string };
  if (!response.ok) throw new Error(body.error || `Calendar feed request failed with ${response.status}.`);
  return body;
}

export function MobileProfilesSurface() {
  const [open, setOpen] = useState(false);
  const [activeProfile, setActiveProfile] = useState<ProfileId>("josh");
  const [switching, setSwitching] = useState<ProfileId | null>(null);
  const [feeds, setFeeds] = useState<Partial<Record<ProfileId, CalendarFeedStatus>>>({});
  const [feedsLoading, setFeedsLoading] = useState(false);
  const [feedBusy, setFeedBusy] = useState<ProfileId | null>(null);
  const [feedMessage, setFeedMessage] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    const syncProfile = () => {
      const active = currentProfileId();
      setActiveProfile(active);
      rememberCurrentWorkspace(active);
    };
    const show = () => {
      syncProfile();
      setFeedsLoading(true);
      setFeedMessage(null);
      setOpen(true);
      root.dataset.lifeosProfilesView = "true";
    };
    const hide = () => {
      setOpen(false);
      delete root.dataset.lifeosProfilesView;
    };

    window.addEventListener("lifeos:open-profiles", show);
    window.addEventListener("lifeos:close-profiles", hide);
    syncProfile();

    return () => {
      window.removeEventListener("lifeos:open-profiles", show);
      window.removeEventListener("lifeos:close-profiles", hide);
      delete root.dataset.lifeosProfilesView;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void Promise.all(PROFILES.map(async (profile) => {
      if (!storedWorkspace(profile.id)) return [profile.id, undefined] as const;
      try {
        const status = await requestCalendarFeed(profile.id, "GET");
        return [profile.id, status] as const;
      } catch {
        return [profile.id, { enabled: false }] as const;
      }
    })).then((entries) => {
      if (cancelled) return;
      setFeeds(Object.fromEntries(entries.filter((entry) => entry[1] !== undefined)) as Partial<Record<ProfileId, CalendarFeedStatus>>);
      setFeedsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const selectProfile = async (profileId: ProfileId) => {
    if (switching) return;
    if (profileId === activeProfile) {
      window.dispatchEvent(new Event("lifeos:close-profiles"));
      return;
    }

    setSwitching(profileId);
    try {
      rememberCurrentWorkspace(activeProfile);
      const nextWorkspace = workspaceFor(profileId);
      // The next profile reconciles its own notification preferences after reload.
      await releaseProfilePushSubscription().catch(() => undefined);
      setPersonalProfileOverride(profileLocalStorage(), profileId);
      setWorkspaceId(nextWorkspace);
      window.location.reload();
    } catch {
      setSwitching(null);
    }
  };

  const updateFeed = async (profile: (typeof PROFILES)[number], regenerate = false) => {
    if (feedBusy) return;
    setFeedBusy(profile.id);
    setFeedMessage(regenerate ? `Replacing ${profile.label}'s private calendar link…` : `Creating ${profile.label}'s private calendar link…`);
    try {
      const status = await requestCalendarFeed(profile.id, "POST", profile.label, regenerate);
      setFeeds((current) => ({ ...current, [profile.id]: status }));
      setFeedMessage(regenerate
        ? `${profile.label}'s old link is disabled. Use the new link in Outlook.`
        : `${profile.label}'s class calendar link is ready for Outlook.`);
    } catch (error) {
      setFeedMessage(error instanceof Error ? error.message : "Calendar link could not be created.");
    } finally {
      setFeedBusy(null);
    }
  };

  const disableFeed = async (profile: (typeof PROFILES)[number]) => {
    if (feedBusy) return;
    setFeedBusy(profile.id);
    setFeedMessage(`Disabling ${profile.label}'s calendar link…`);
    try {
      const status = await requestCalendarFeed(profile.id, "DELETE");
      setFeeds((current) => ({ ...current, [profile.id]: status }));
      setFeedMessage(`${profile.label}'s calendar link is disabled.`);
    } catch (error) {
      setFeedMessage(error instanceof Error ? error.message : "Calendar link could not be disabled.");
    } finally {
      setFeedBusy(null);
    }
  };

  const copyFeed = async (profile: (typeof PROFILES)[number], status: CalendarFeedStatus | undefined) => {
    const url = feedUrl(status);
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setFeedMessage(`${profile.label}'s Outlook subscription link copied.`);
    } catch {
      setFeedMessage("Copy failed. Select the private link below and copy it manually.");
    }
  };

  return (
    <main className={styles.surface} aria-label="Profiles">
      <header className={styles.header}>
        <div>
          <span>LifeOS</span>
          <h1>Profiles</h1>
        </div>
        <div className={styles.headerActions}><UserRound aria-hidden="true" size={27} /><button type="button" aria-label="Close profiles" onClick={() => window.dispatchEvent(new Event("lifeos:close-profiles"))}><X size={18} /></button></div>
      </header>

      <section className={styles.list} aria-label="Choose a profile">
        {PROFILES.map((profile) => {
          const active = activeProfile === profile.id;
          const pending = switching === profile.id;
          return (
            <button
              key={profile.id}
              type="button"
              className={styles.profile}
              data-active={active}
              disabled={Boolean(switching)}
              onClick={() => selectProfile(profile.id)}
            >
              <span className={styles.avatar} aria-hidden="true">{profile.initial}</span>
              <span className={styles.copy}>
                <strong>{profile.label}</strong>
                <small>{pending ? "Switching…" : active ? "Current profile" : "Switch profile"}</small>
              </span>
              {active && <Check className={styles.check} aria-hidden="true" size={22} />}
            </button>
          );
        })}
      </section>

      <section className={styles.subscriptions} aria-labelledby="calendar-subscriptions-title">
        <div className={styles.subscriptionsHeader}>
          <span className={styles.subscriptionIcon} aria-hidden="true"><CalendarDays size={18} /></span>
          <div>
            <h2 id="calendar-subscriptions-title">Calendar subscriptions</h2>
            <p>Private, read-only class links for Outlook. Each profile gets its own link.</p>
          </div>
        </div>

        <div className={styles.subscriptionList}>
          {PROFILES.map((profile) => {
            const workspaceReady = Boolean(storedWorkspace(profile.id));
            const status = feeds[profile.id];
            const url = feedUrl(status);
            const busy = feedBusy === profile.id;
            return (
              <article key={profile.id} className={styles.subscriptionCard}>
                <div className={styles.subscriptionTopRow}>
                  <div>
                    <strong>{profile.label}</strong>
                    <span>{status?.enabled ? "Outlook link active" : workspaceReady ? "No link yet" : "Open profile once first"}</span>
                  </div>
                  {status?.enabled && <span className={styles.feedActive}>Active</span>}
                </div>

                {url && (
                  <input
                    className={styles.feedField}
                    type="text"
                    value={url}
                    readOnly
                    aria-label={`${profile.label} private Outlook subscription link`}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                )}

                <div className={styles.subscriptionActions}>
                  {status?.enabled ? (
                    <>
                      <button type="button" onClick={() => void copyFeed(profile, status)} disabled={Boolean(feedBusy)}>
                        <Copy aria-hidden="true" size={14} /> Copy link
                      </button>
                      <button type="button" onClick={() => void updateFeed(profile, true)} disabled={Boolean(feedBusy)}>
                        <RefreshCw aria-hidden="true" size={14} className={busy ? styles.spin : undefined} /> Regenerate
                      </button>
                      <button type="button" onClick={() => void disableFeed(profile)} disabled={Boolean(feedBusy)}>
                        <Unlink aria-hidden="true" size={14} /> Disable
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className={styles.feedPrimary}
                      onClick={() => void updateFeed(profile)}
                      disabled={!workspaceReady || Boolean(feedBusy) || feedsLoading}
                    >
                      <Link2 aria-hidden="true" size={14} /> {busy ? "Creating…" : "Create Outlook link"}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        <p className={styles.subscriptionNote}>Anyone with one of these links can read that profile’s classes. Regenerate it if it is ever shared accidentally.</p>
        {feedMessage && <p className={styles.feedMessage} role="status">{feedMessage}</p>}
      </section>
    </main>
  );
}
