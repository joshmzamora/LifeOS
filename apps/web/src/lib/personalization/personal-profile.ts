import { ARAV_PROFILE } from "./arav-profile";
import { JOSH_FALL_2026_CLASS_EVENTS } from "./josh-fall-2026-schedule";
import { JOSH_PROFILE, type PersonalLifeOSProfile } from "./josh-profile";
import { JOEL_PROFILE } from "./joel-profile";

export interface PersonalProfileStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const PERSONAL_PROFILE_STORAGE_KEY = "lifeos.personal-profile.v1";
/** Saved data from before a choice was recorded, and unknown old choices, are Josh's. */
const LEGACY_PROFILE_ID = "josh";
type ProfileChoiceStorage = Pick<Storage, "getItem"> & Partial<Pick<Storage, "key" | "length">>;

/**
 * The saved choice, or who this browser is without one. Data from before choices were saved stays Josh's;
 * a new browser, and an install whose "Who are you?" is unanswered, is the private `none` profile.
 * app/layout.tsx copies this function into the page, so it uses nothing from outside itself.
 */
export function startingProfileId(storage: ProfileChoiceStorage): string {
  const chosen = storage.getItem("lifeos.personal-profile.v1");
  if (chosen !== null) return chosen;
  if (storage.getItem("pod.profile-pending.v1") === "1") return "none";
  if (storage.getItem("lifeos.workspace") !== null) return "josh";
  for (let index = 0; index < (storage.length ?? 0); index++) {
    if (storage.key?.(index)?.startsWith("lifeos.")) return "josh";
  }
  return "none";
}

const JOSH_ACTIVE_PROFILE: PersonalLifeOSProfile = {
  ...JOSH_PROFILE,
  version: 5,
  events: [
    ...JOSH_PROFILE.events.filter((event) => event.category !== "UT Dallas"),
    ...JOSH_FALL_2026_CLASS_EVENTS,
  ],
};

const PROFILES: Record<string, PersonalLifeOSProfile> = {
  josh: JOSH_ACTIVE_PROFILE,
  joel: JOEL_PROFILE,
  arav: ARAV_PROFILE,
};

function normalizedProfileId(value: string | undefined | null): string | null {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return null;
  if (["none", "off", "disabled", "false"].includes(normalized)) return null;
  return normalized;
}

export function resolvePersonalProfile(storage?: ProfileChoiceStorage): PersonalLifeOSProfile | null {
  let id: string | null = null;
  try { id = storage ? normalizedProfileId(startingProfileId(storage)) : null; } catch { /* Nothing readable: nobody. */ }
  return id === null ? null : PROFILES[id] ?? PROFILES[LEGACY_PROFILE_ID];
}

export function getPersonalProfile(id: string): PersonalLifeOSProfile {
  if (!PROFILES[id]) throw new Error(`Unknown LifeOS personal profile: ${id}`);
  return PROFILES[id];
}

export function setPersonalProfileOverride(storage: PersonalProfileStorage, profileId: string | null): void {
  if (profileId === null) {
    storage.setItem(PERSONAL_PROFILE_STORAGE_KEY, "none");
    return;
  }
  const normalized = normalizedProfileId(profileId);
  if (!normalized || !PROFILES[normalized]) throw new Error(`Unknown LifeOS personal profile: ${profileId}`);
  storage.setItem(PERSONAL_PROFILE_STORAGE_KEY, normalized);
}
