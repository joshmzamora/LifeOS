"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  DEFAULT_UTD_INTEGRATION_PREFERENCES,
  PUBLIC_UTD_INTEGRATION_IDS,
  loadUtdIntegrationPreferences,
  saveUtdIntegrationPreferences,
  setUtdIntegrationEnabled,
  type UtdIntegrationPreferences,
} from "@/lib/integrations/utd/preferences";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { AcademicOverview } from "./academic-overview";
import { SemesterPressureOverview } from "./semester-pressure-overview";
import { UtdHub } from "./utd-hub";
import styles from "./utd-integration-surface.module.css";

const ACTIVE_VIEW_STORAGE_KEY = "lifeos.active-view.v1";

function initialPreferences(): UtdIntegrationPreferences {
  if (typeof window === "undefined") return DEFAULT_UTD_INTEGRATION_PREFERENCES;
  return loadUtdIntegrationPreferences(window.localStorage);
}

function activeProfileIsJosh(): boolean {
  return typeof window !== "undefined" && resolvePersonalProfile(window.localStorage)?.id === "josh";
}

function sameElements(current: HTMLElement[], next: HTMLElement[]): boolean {
  return current.length === next.length && current.every((item, index) => item === next[index]);
}

function UtdSettings({
  preferences,
  onChange,
}: {
  preferences: UtdIntegrationPreferences;
  onChange(next: UtdIntegrationPreferences): void;
}) {
  const selectedPublicCount = preferences.sourceIds.filter((id) => PUBLIC_UTD_INTEGRATION_IDS.includes(id)).length;

  return (
    <section className={styles.settingsPanel} aria-labelledby="utd-integrations-title">
      <div className={styles.settingsTop}>
        <div>
          <p className={styles.eyebrow}>Campus</p>
          <h2 id="utd-integrations-title">UT Dallas</h2>
          <p className={styles.settingsDescription}>
            Turn this on to add the UTD tab. Live campus sources remain individually opt-in and official student tools open their UTD websites.
          </p>
        </div>
        <button
          type="button"
          className={styles.masterSwitch}
          role="switch"
          aria-checked={preferences.enabled}
          aria-label="Enable UT Dallas integrations"
          data-active={preferences.enabled}
          onClick={() => onChange(setUtdIntegrationEnabled(preferences, !preferences.enabled))}
        />
      </div>

      {preferences.enabled && (
        <div className={styles.settingsEnabled}>
          <div>
            <strong>UTD tab enabled</strong>
            <span>{selectedPublicCount} of {PUBLIC_UTD_INTEGRATION_IDS.length} public sources on</span>
          </div>
          <div className={styles.settingsActions}>
            <button type="button" onClick={() => onChange({ ...preferences, sourceIds: [...PUBLIC_UTD_INTEGRATION_IDS] })}>
              All on
            </button>
            <button type="button" onClick={() => onChange({ ...preferences, sourceIds: [] })}>
              All off
            </button>
          </div>
        </div>
      )}

      <p className={styles.settingsNote}>
        Campus events and academic dates stay discover-only until you press Add. NetID systems open the official UTD portal and LifeOS never stores your UTD password.
      </p>
    </section>
  );
}

export function UtdIntegrationSurface() {
  const [preferences, setPreferences] = useState<UtdIntegrationPreferences>(initialPreferences);
  const [joshProfileActive, setJoshProfileActive] = useState(false);
  const [utdActive, setUtdActive] = useState(false);
  const [settingsHost, setSettingsHost] = useState<HTMLElement | null>(null);
  const [workspaceHost, setWorkspaceHost] = useState<HTMLElement | null>(null);
  const [navHosts, setNavHosts] = useState<HTMLElement[]>([]);

  const openUtdView = useCallback(() => {
    if (!activeProfileIsJosh()) return;
    setUtdActive(true);
    document.documentElement.dataset.lifeosUtdView = "true";
    document.querySelector<HTMLElement>(".workspace")?.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  const closeUtdView = useCallback(() => {
    setUtdActive(false);
    delete document.documentElement.dataset.lifeosUtdView;
  }, []);

  const changePreferences = useCallback((next: UtdIntegrationPreferences) => {
    if (!activeProfileIsJosh()) return;
    const saved = saveUtdIntegrationPreferences(window.localStorage, next);
    setPreferences(saved);
    if (!saved.enabled) closeUtdView();
  }, [closeUtdView]);

  useEffect(() => {
    setJoshProfileActive(activeProfileIsJosh());
  }, []);

  useEffect(() => {
    if (joshProfileActive && preferences.enabled) document.documentElement.dataset.lifeosUtdEnabled = "true";
    else delete document.documentElement.dataset.lifeosUtdEnabled;
    if (!joshProfileActive) closeUtdView();
    return () => {
      delete document.documentElement.dataset.lifeosUtdEnabled;
    };
  }, [closeUtdView, joshProfileActive, preferences.enabled]);

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(ACTIVE_VIEW_STORAGE_KEY) === "utd") {
        window.sessionStorage.removeItem(ACTIVE_VIEW_STORAGE_KEY);
      }
    } catch {
      // Clearing the legacy UTD tab value is only a navigation convenience.
    }
  }, []);

  useEffect(() => {
    const handleNavigationClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const button = target.closest<HTMLButtonElement>(".primary-nav .nav-item");
      if (!button || button.dataset.lifeosUtdNav === "true") return;
      closeUtdView();
    };
    document.addEventListener("click", handleNavigationClick, true);
    return () => document.removeEventListener("click", handleNavigationClick, true);
  }, [closeUtdView]);

  useEffect(() => {
    let frame = 0;
    const syncHosts = () => {
      frame = 0;
      const nextSettings = document.querySelector<HTMLElement>(".settings-view");
      const nextWorkspace = document.querySelector<HTMLElement>(".workspace");
      const nextNavHosts = [...document.querySelectorAll<HTMLElement>(".primary-nav")];
      setSettingsHost((current) => current === nextSettings ? current : nextSettings);
      setWorkspaceHost((current) => current === nextWorkspace ? current : nextWorkspace);
      setNavHosts((current) => sameElements(current, nextNavHosts) ? current : nextNavHosts);
    };

    const scheduleSync = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(syncHosts);
    };
    const observer = new MutationObserver(scheduleSync);
    observer.observe(document.body, { childList: true, subtree: true });
    scheduleSync();
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <>
      {joshProfileActive && settingsHost && createPortal(
        <UtdSettings preferences={preferences} onChange={changePreferences} />,
        settingsHost,
      )}

      {joshProfileActive && preferences.enabled && navHosts.map((host, index) => createPortal(
        <button
          type="button"
          className={`nav-item ${styles.utdNavItem}`}
          data-active={utdActive}
          data-lifeos-utd-nav="true"
          aria-current={utdActive ? "page" : undefined}
          onClick={openUtdView}
        >
          <span className={styles.utdTabGlyph} aria-hidden="true">U</span>
          <span>UTD</span>
        </button>,
        host,
        `utd-nav-${index}`,
      ))}

      {joshProfileActive && workspaceHost && createPortal(
        <section className={`view ${styles.utdViewHost}`} data-lifeos-utd-view-host="true">
          <UtdHub preferences={preferences} onChangePreferences={changePreferences} />
          <AcademicOverview />
          <SemesterPressureOverview />
        </section>,
        workspaceHost,
      )}
    </>
  );
}
