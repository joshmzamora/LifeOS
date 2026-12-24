"use client";

import { useEffect, useState } from "react";
import { PERSONAL_PROFILE_STORAGE_KEY, resolvePersonalProfile, setPersonalProfileOverride } from "@/lib/personalization/personal-profile";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { getWorkspaceId, setWorkspaceId, WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace";

export type ProfileId = "josh" | "joel" | "arav";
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
/** Read past the profile storage, which always names someone. iOS can carry the choice over from the website. */
function profileChosen(): boolean {
  try { return window.localStorage.getItem(PERSONAL_PROFILE_STORAGE_KEY) !== null; } catch { return true; }
}
/** Nobody, for someone only looking around: their private workspace must never be filed under a roommate. */
function currentProfileId(): ProfileId | null {
  try {
    const profileId = resolvePersonalProfile(profileLocalStorage())?.id;
    if (!profileId) return null;
    return profileId === "joel" || profileId === "arav" ? profileId : "josh";
  } catch { return null; }
}
function rememberCurrentWorkspace(profileId: ProfileId | null): void {
  if (!profileId) return;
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

/** Files the current workspace, then makes this browser someone else's (null: nobody's). The caller reloads. */
export async function switchProfile(profileId: ProfileId | null): Promise<void> {
  rememberCurrentWorkspace(currentProfileId());
  const nextWorkspace = profileId && workspaceFor(profileId);
  await releaseLegacyPushSubscription().catch(() => undefined);
  setPersonalProfileOverride(profileLocalStorage(), profileId);
  if (nextWorkspace) setWorkspaceId(nextWorkspace);
}

export function useMobileProfilesSurface() {
  const [open, setOpen] = useState(false);
  /** A new install, where nobody has said who it is for. */
  const [asking, setAsking] = useState(false);
  const [activeProfile, setActiveProfile] = useState<ProfileId | null>(null);
  const [switching, setSwitching] = useState<ProfileId | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    const syncProfile = () => {
      const active = currentProfileId();
      setActiveProfile(active);
      rememberCurrentWorkspace(active);
    };
    const show = (event: Event) => {
      syncProfile();
      const ask = Boolean((event as CustomEvent<{ ask?: boolean }>).detail?.ask);
      const needsAnswer = !profileChosen();
      setAsking((current) => (current || ask || root.hasAttribute("data-lifeos-new")) && needsAnswer);
      setOpen(true);
      root.dataset.lifeosProfilesView = "true";
    };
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
      await switchProfile(profileId);
      window.location.reload();
    } catch { setSwitching(null); }
  }

  /** Someone visiting: nobody's profile, and a private workspace of their own. */
  function lookAround() {
    setPersonalProfileOverride(profileLocalStorage(), null);
    window.location.reload();
  }

  return { lookAround, open, asking, activeProfile, switching, selectProfile };
}
