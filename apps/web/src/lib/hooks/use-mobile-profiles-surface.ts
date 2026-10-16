"use client";

import { useEffect, useState } from "react";
import {
  resolvePersonalProfile,
  setPersonalProfileOverride,
} from "@/lib/personalization/personal-profile";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import {
  getWorkspaceId,
  setWorkspaceId,
  WORKSPACE_HEADER,
  WORKSPACE_ID_PATTERN,
} from "@/lib/storage/workspace";

export type ProfileId = "josh" | "joel" | "arav";

export interface CalendarFeedStatus {
  enabled: boolean;
  token?: string;
  profileLabel?: string;
  updatedAt?: string;
}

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
    ...(method === "POST" ? { body: JSON.stringify({ profileLabel, regenerate }) } : {}),
  });
  const body = await response.json() as CalendarFeedStatus & { error?: string };
  if (!response.ok) throw new Error(body.error || `Calendar feed request failed with ${response.status}.`);
  return body;
}

export function storedWorkspace(profileId: ProfileId): string | null {
  try {
    const stored = profileLocalStorage().getItem(workspaceKey(profileId));
    return stored && WORKSPACE_ID_PATTERN.test(stored) ? stored : null;
  } catch {
    return null;
  }
}

export function calendarFeedUrl(status: CalendarFeedStatus | undefined): string | null {
  if (!status?.enabled || !status.token || typeof window === "undefined") return null;
  return `${window.location.origin}/calendar/${status.token}.ics`;
}

export function useMobileProfilesSurface() {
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
        return [profile.id, await requestCalendarFeed(profile.id, "GET")] as const;
      } catch {
        return [profile.id, { enabled: false }] as const;
      }
    })).then((entries) => {
      if (cancelled) return;
      setFeeds(Object.fromEntries(entries.filter((entry) => entry[1] !== undefined)) as Partial<Record<ProfileId, CalendarFeedStatus>>);
      setFeedsLoading(false);
    });
    return () => { cancelled = true; };
  }, [open]);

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
    } catch {
      setSwitching(null);
    }
  }

  async function updateFeed(profile: (typeof PROFILES)[number], regenerate = false) {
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
  }

  async function disableFeed(profile: (typeof PROFILES)[number]) {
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
  }

  async function copyFeed(profile: (typeof PROFILES)[number], status: CalendarFeedStatus | undefined) {
    const url = calendarFeedUrl(status);
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setFeedMessage(`${profile.label}'s Outlook subscription link copied.`);
    } catch {
      setFeedMessage("Copy failed. Select the private link below and copy it manually.");
    }
  }

  return {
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
  };
}
