"use client";

import { VIBES } from "@/lib/preferences/vibes";
import { OPENED_KEY } from "@/lib/brand/front-door-keys";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { PERSONAL_PROFILE_STORAGE_KEY, resolvePersonalProfile, setPersonalProfileOverride } from "@/lib/personalization/personal-profile";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { getWorkspaceId, setWorkspaceId, WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace";

export type ProfileId = "josh" | "joel" | "arav";
// Start only the read while the chooser is open. Closing it must never unsubscribe.
async function legacySubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return registration?.pushManager?.getSubscription() ?? null;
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
export async function switchProfile(profileId: ProfileId | null, lookup = legacySubscription()): Promise<void> {
  rememberCurrentWorkspace(currentProfileId());
  const nextWorkspace = profileId && workspaceFor(profileId);
  // An old browser registration or unsubscribe request can hang indefinitely.
  // Give cleanup a short head start. The registrar retries on the new page.
  const cleanup = lookup.then(subscription => subscription?.unsubscribe()).catch(() => undefined);
  let timeout: number | undefined;
  try {
    await Promise.race([cleanup, new Promise<void>(resolve => { timeout = window.setTimeout(resolve, 250); })]);
  } finally {
    window.clearTimeout(timeout);
  }
  setPersonalProfileOverride(profileLocalStorage(), profileId);
  if (nextWorkspace) setWorkspaceId(nextWorkspace);
}

// Only the first choice can proceed in place. Never rebind an existing
// adapter: an outstanding write belongs to the profile that started it.
function startProfile(id: ProfileId | null, start: () => void) {
  const raw = window.localStorage;
  if (raw.getItem(PERSONAL_PROFILE_STORAGE_KEY) !== null) {
    window.location.reload();
    return;
  }
  // An interrupted install may have left a guest workspace. Allocate the
  // selected person's mapping before the legacy Josh fallback can adopt it.
  if (id && !WORKSPACE_ID_PATTERN.test(raw.getItem(workspaceKey(id)) ?? "")) {
    raw.setItem(workspaceKey(id), crypto.randomUUID());
  }
  setPersonalProfileOverride(raw, id);
  const profile = id ?? "none";
  if (profileLocalStorage().getItem(PERSONAL_PROFILE_STORAGE_KEY) !== profile) {
    window.location.reload();
    return;
  }
  const root = document.documentElement;
  root.dataset.lifeosProfile = profile;
  root.dataset.lifeosLaunch = "again";
  root.removeAttribute("data-lifeos-new");
  try {
    raw.removeItem("pod.profile-pending.v1");
    sessionStorage.setItem(OPENED_KEY, "1");
  } catch { /* The saved profile also marks setup complete on the next launch. */ }
  start();
}

export function useMobileProfilesSurface(onFirstChoice?: () => void) {
  const initial = Boolean(onFirstChoice);
  const [open, setOpen] = useState(initial);
  /** A new install, where nobody has said who it is for. */
  const [asking, setAsking] = useState(initial);
  const [activeProfile, setActiveProfile] = useState<ProfileId | null>(null);
  const [switching, setSwitching] = useState<ProfileId | null>(null);

  const pendingLookup = useRef<Promise<PushSubscription | null> | undefined>(undefined);
  const prepareSwitch = () => {
    pendingLookup.current = legacySubscription().catch(() => null);
  };
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => {
    if (!initial) return;
    const root = document.documentElement;
    const look = VIBES.find(({ id }) => id === root.dataset.lifeosIcon)?.look;
    if (look) {
      root.dataset.lifeosAccent = look.accent;
      root.dataset.lifeosLettering = look.lettering;
      root.dataset.lifeosCorners = look.corners;
      root.dataset.lifeosMotion = look.motion;
    }
    root.dataset.lifeosProfilesView = "true";
    return () => { delete root.dataset.lifeosProfilesView; };
  }, [initial]);

  useEffect(() => {
    if (initial) return;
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
    const hide = () => { pendingLookup.current = undefined; setOpen(false); delete root.dataset.lifeosProfilesView; };
    window.addEventListener("lifeos:open-profiles", show);
    window.addEventListener("lifeos:close-profiles", hide);
    syncProfile();
    return () => {
      window.removeEventListener("lifeos:open-profiles", show);
      window.removeEventListener("lifeos:close-profiles", hide);
      delete root.dataset.lifeosProfilesView;
    };
  }, [initial]);

  async function selectProfile(profileId: ProfileId) {
    if (switching) return;
    if (profileId === activeProfile) {
      window.dispatchEvent(new Event("lifeos:close-profiles"));
      return;
    }
    setSwitching(profileId);
    try {
      if (onFirstChoice) return startProfile(profileId, onFirstChoice);
      await switchProfile(profileId, pendingLookup.current);
      window.location.reload();
    } catch { setSwitching(null); setFailed(true); }
  }

  /** Someone visiting: nobody's profile, and a private workspace of their own. */
  function lookAround() {
    if (onFirstChoice) {
      try { startProfile(null, onFirstChoice); } catch { setFailed(true); }
      return;
    }
    setPersonalProfileOverride(profileLocalStorage(), null);
    window.location.reload();
  }

  return { prepareSwitch, lookAround, open, asking, failed, activeProfile, switching, selectProfile };
}
