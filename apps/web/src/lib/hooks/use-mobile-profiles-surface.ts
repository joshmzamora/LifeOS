"use client";

import { useEffect, useState } from "react";
import { resolvePersonalProfile, setPersonalProfileOverride } from "@/lib/personalization/personal-profile";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { getWorkspaceId, setWorkspaceId, WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace";

export type ProfileId = "josh" | "joel" | "arav";
export interface CalendarFeedStatus { enabled: boolean; token?: string; profileLabel?: string; updatedAt?: string; }

async function releaseLegacyPushSubscription(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (subscription) await subscription.unsubscribe().catch(() => false);
}

export const PROFILES: Array<{ id: ProfileId; label: string; initial: string }> = [
  { id: "josh", label: "Josh", initial: "J" },
  { id: "joel", label: "Joel", initial: "J" },
  { id: "arav", label: "Arav", initial: "A" },
];

function workspaceKey(profileId: ProfileId): string { return `lifeos.profile-workspace.${profileId}.v1`; }
function currentProfileId(): ProfileId {
  try {
    const profileId = resolvePersonalProfile(profileLocalStorage())?.id;
    return profileId === "joel" || profileId === "arav" ? profileId : "josh";
  } catch { return "josh"; }
}
function rememberCurrentWorkspace(profileId: ProfileId): void {
  try {
    const key = workspaceKey(profileId);
    const existing = profileLocalStorage().getItem(key);
    if (existing && WORKSPACE_ID_PATTERN.test(existing)) return;
    profileLocalStorage().setItem(key, getWorkspaceId());
  } catch { /* Optional local profile mapping. */ }
}
export function storedWorkspace(profileId: ProfileId): string | null {
  try {
    const stored = profileLocalStorage().getItem(workspaceKey(profileId));
    return stored && WORKSPACE_ID_PATTERN.test(stored) ? stored : null;
  } catch { return null; }
}
function workspaceFor(profileId: ProfileId): string {
  const existing = storedWorkspace(profileId);
  if (existing) return existing;
  try {
    const created = crypto.randomUUID();
    profileLocalStorage().setItem(workspaceKey(profileId), created);
    return created;
  } catch { return crypto.randomUUID(); }
}

/** Retained for callers that already hold a status; feed administration lives in Settings. */
export function calendarFeedUrl(status: CalendarFeedStatus | undefined): string | null {
  if (!status?.enabled || !status.token || typeof window === "undefined") return null;
  return `${window.location.origin}/calendar/${status.token}.ics`;
}

export function useMobileProfilesSurface() {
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
    const show = () => { syncProfile(); setOpen(true); root.dataset.lifeosProfilesView = "true"; };
    const hide = () => { setOpen(false); delete root.dataset.lifeosProfilesView; };
    window.addEventListener("lifeos:open-profiles", show);
    window.addEventListener("lifeos:close-profiles", hide);
    syncProfile();
    return () => {
      window.removeEventListener("lifeos:open-profiles", show);
      window.removeEventListener("lifeos:close-profiles", hide);
      delete root.dataset.lifeosProfilesView;
    };
  }, []);

  async function selectProfile(profileId: ProfileId) {
    if (switching) return;
    if (profileId === activeProfile) {
      window.dispatchEvent(new Event("lifeos:close-profiles"));
      return;
    }
    setSwitching(profileId);
    try {
      rememberCurrentWorkspace(activeProfile);
      const nextWorkspace = workspaceFor(profileId);
      await releaseLegacyPushSubscription().catch(() => undefined);
      setPersonalProfileOverride(profileLocalStorage(), profileId);
      setWorkspaceId(nextWorkspace);
      window.location.reload();
    } catch { setSwitching(null); }
  }

  return { open, activeProfile, switching, selectProfile };
}
