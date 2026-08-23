"use client";

import { Check, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import { resolvePersonalProfile, setPersonalProfileOverride } from "@/lib/personalization/personal-profile";
import { getWorkspaceId, setWorkspaceId, WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace";
import styles from "./mobile-profiles-surface.module.css";

type ProfileId = "josh" | "joel" | "arav";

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
    const profileId = resolvePersonalProfile(window.localStorage)?.id;
    return profileId === "joel" || profileId === "arav" ? profileId : "josh";
  } catch {
    return "josh";
  }
}

function rememberCurrentWorkspace(profileId: ProfileId): void {
  try {
    const key = workspaceKey(profileId);
    const existing = window.localStorage.getItem(key);
    if (existing && WORKSPACE_ID_PATTERN.test(existing)) return;
    window.localStorage.setItem(key, getWorkspaceId());
  } catch {
    // Switching still works in normal browser storage environments.
  }
}

function workspaceFor(profileId: ProfileId): string {
  try {
    const key = workspaceKey(profileId);
    const stored = window.localStorage.getItem(key);
    if (stored && WORKSPACE_ID_PATTERN.test(stored)) return stored;
    const created = crypto.randomUUID();
    window.localStorage.setItem(key, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

export function MobileProfilesSurface() {
  const [open, setOpen] = useState(false);
  const [activeProfile, setActiveProfile] = useState<ProfileId>("josh");
  const [switching, setSwitching] = useState<ProfileId | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    const syncProfile = () => {
      const active = currentProfileId();
      setActiveProfile(active);
      rememberCurrentWorkspace(active);
    };
    const show = () => {
      syncProfile();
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

  if (!open) return null;

  const selectProfile = (profileId: ProfileId) => {
    if (switching) return;
    if (profileId === activeProfile) {
      window.dispatchEvent(new Event("lifeos:close-profiles"));
      return;
    }

    setSwitching(profileId);
    try {
      rememberCurrentWorkspace(activeProfile);
      const nextWorkspace = workspaceFor(profileId);
      setPersonalProfileOverride(window.localStorage, profileId);
      setWorkspaceId(nextWorkspace);
      window.location.reload();
    } catch {
      setSwitching(null);
    }
  };

  return (
    <main className={styles.surface} aria-label="Profiles">
      <header className={styles.header}>
        <div>
          <span>LifeOS</span>
          <h1>Profiles</h1>
        </div>
        <UserRound aria-hidden="true" size={27} />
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
    </main>
  );
}
