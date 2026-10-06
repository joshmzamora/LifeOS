"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { GymSurface } from "@/components/gym-surface";
import desktopStyles from "./gym-surface-desktop.module.css";
import appStyles from "./gym-app-polish.module.css";

const GYM_STORAGE_KEY = "lifeos.gym.v1";

type StoredGymState = {
  location?: ({ autoOpen?: boolean } & Record<string, unknown>) | null;
} & Record<string, unknown>;

export function disableGymLocationAutoFind(): void {
  if (typeof window === "undefined") return;

  try {
    const raw = profileLocalStorage().getItem(GYM_STORAGE_KEY);
    if (!raw) return;

    const parsed = JSON.parse(raw) as StoredGymState | null;
    if (!parsed || typeof parsed !== "object" || !parsed.location || parsed.location.autoOpen === false) return;

    profileLocalStorage().setItem(GYM_STORAGE_KEY, JSON.stringify({
      ...parsed,
      location: {
        ...parsed.location,
        autoOpen: false,
      },
    }));
  } catch {
    // Gym remains usable even if its optional local preference state is unavailable.
  }
}

/**
 * Temporary compatibility wrapper while gym location auto-find is disabled.
 * Keep saved coordinates intact so the feature can be restored later without
 * destroying user data, but force automatic geofence opening off before the
 * real Gym surface reads its initial state.
 */
export function GymSurfaceWithoutLocationAutoFind() {
  disableGymLocationAutoFind();
  return <div className={`${desktopStyles.desktopGym} ${appStyles.gymApp}`}><GymSurface locationSettingsEnabled={false} /></div>;
}
