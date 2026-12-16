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
export const DEFAULT_PERSONAL_PROFILE_ID = "josh";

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

export function configuredPersonalProfileId(): string | null {
  const configured = process.env.NEXT_PUBLIC_LIFEOS_PERSONAL_PROFILE;
  return configured === undefined
    ? DEFAULT_PERSONAL_PROFILE_ID
    : normalizedProfileId(configured);
}

export function resolvePersonalProfile(storage?: Pick<PersonalProfileStorage, "getItem">): PersonalLifeOSProfile | null {
  let override: string | null = null;
  try { override = storage?.getItem(PERSONAL_PROFILE_STORAGE_KEY) ?? null; } catch { /* Use configured default. */ }
  const id = override === null ? configuredPersonalProfileId() : normalizedProfileId(override);
  return id === null ? null : PROFILES[id] ?? PROFILES[DEFAULT_PERSONAL_PROFILE_ID];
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

export function clearPersonalProfileOverride(storage: PersonalProfileStorage): void {
  if (storage.removeItem) storage.removeItem(PERSONAL_PROFILE_STORAGE_KEY);
}
