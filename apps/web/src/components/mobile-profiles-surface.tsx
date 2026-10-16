"use client";

import { CalendarDays, Check, Copy, Link2, RefreshCw, Unlink, UserRound, X } from "lucide-react";
import {
  PROFILES,
  calendarFeedUrl,
  storedWorkspace,
  useMobileProfilesSurface,
} from "@/lib/hooks/use-mobile-profiles-surface";
import { mobileProfilesSurfaceStyles as styles } from "@/components/lifeos-style-classes";

export function MobileProfilesSurface() {
  const profiles = useMobileProfilesSurface();
  const {
    open,
    activeProfile,
    switching,
    feeds,
    feedsLoading,
    feedBusy,
    feedMessage,
    selectProfile,
    updateFeed,
    disableFeed,
    copyFeed,
  } = profiles;

  if (!open) return null;

  return (
    <main className={styles.surface} aria-label="Profiles">
      <header className={styles.header}>
        <div><span>LifeOS</span><h1 className="lifeos-page-title">Profiles</h1></div>
        <div className={styles.headerActions}>
          <UserRound aria-hidden="true" size={27} />
          <button type="button" aria-label="Close profiles" onClick={() => window.dispatchEvent(new Event("lifeos:close-profiles"))}><X size={18} /></button>
        </div>
      </header>

      <section className={styles.list} aria-label="Choose a profile">
        {PROFILES.map((profile) => {
          const active = activeProfile === profile.id;
          const pending = switching === profile.id;
          return (
            <button key={profile.id} type="button" className={styles.profile} data-active={active} disabled={Boolean(switching)} onClick={() => void selectProfile(profile.id)}>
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
            const url = calendarFeedUrl(status);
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
                      <button type="button" onClick={() => void copyFeed(profile, status)} disabled={Boolean(feedBusy)}><Copy aria-hidden="true" size={14} /> Copy link</button>
                      <button type="button" onClick={() => void updateFeed(profile, true)} disabled={Boolean(feedBusy)}><RefreshCw aria-hidden="true" size={14} className={busy ? styles.spin : undefined} /> Regenerate</button>
                      <button type="button" onClick={() => void disableFeed(profile)} disabled={Boolean(feedBusy)}><Unlink aria-hidden="true" size={14} /> Disable</button>
                    </>
                  ) : (
                    <button type="button" className={styles.feedPrimary} onClick={() => void updateFeed(profile)} disabled={!workspaceReady || Boolean(feedBusy) || feedsLoading}>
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
