/**
 * Restricted ("basic") shell rules for the Joel and Arav profiles.
 *
 * Joel and Arav get exactly four destinations — Calendar (Upcoming only),
 * Gym, Chores and Dining — while Josh keeps the full shell. This module is
 * the single pure owner of that policy: navigation tabs, route guards and
 * view gating all consult it instead of re-checking profile ids. It never
 * touches browser storage at module scope; callers pass a storage adapter
 * or use the guarded browser helper below.
 */
import type { AppView, UtdSection } from "@/components/navigation";
import { resolvePersonalProfile } from "./personal-profile";

export const BASIC_PROFILE_IDS = ["joel", "arav"] as const;
export type BasicProfileId = (typeof BASIC_PROFILE_IDS)[number];

export function isBasicProfile(profileId: string | null | undefined): profileId is BasicProfileId {
  return profileId === "joel" || profileId === "arav";
}

/** Views basic profiles may open directly; everything else redirects. */
export const BASIC_ALLOWED_VIEWS: readonly AppView[] = ["upcoming", "utd", "roommates"];

export interface RestrictedRoute {
  view: AppView;
  utdSection?: UtdSection;
}

/**
 * Resolve a requested route for a profile. Full profiles pass through
 * unchanged. Basic profiles keep Upcoming, Gym/Dining and Chores; Week,
 * To Do, More, Settings and Campus hours redirect to their closest basic
 * destination (Upcoming, or Dining for Hours).
 */
export function resolveRestrictedView(
  profileId: string | null | undefined,
  view: AppView,
  utdSection?: UtdSection,
): RestrictedRoute {
  if (!isBasicProfile(profileId)) return { view, utdSection };
  if (view === "upcoming" || view === "roommates") return { view };
  if (view === "utd") return { view: "utd", utdSection: utdSection === "gym" ? "gym" : "dining" };
  return { view: "upcoming" };
}

export function isViewAllowedForProfile(
  profileId: string | null | undefined,
  view: AppView,
  utdSection?: UtdSection,
): boolean {
  const resolved = resolveRestrictedView(profileId, view, utdSection);
  return resolved.view === view && resolved.utdSection === utdSection;
}

/** Active profile id from an explicit storage adapter; defaults to Josh. */
export function activeProfileId(
  storage?: Pick<Storage, "getItem">,
): string {
  try {
    return resolvePersonalProfile(storage)?.id ?? "josh";
  } catch {
    return "josh";
  }
}

/**
 * Browser-side active profile id. The pre-paint layout script stamps the
 * resolved profile on <html data-lifeos-profile>, so this stays correct
 * without touching storage during React render or server prerendering.
 */
export function browserActiveProfileId(): string {
  if (typeof window === "undefined") return "josh";
  const stamped = document.documentElement.dataset.lifeosProfile;
  if (stamped === "josh" || stamped === "joel" || stamped === "arav") return stamped;
  try {
    return activeProfileId(window.localStorage);
  } catch {
    return "josh";
  }
}
