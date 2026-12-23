import { resolvePersonalProfile } from "./personal-profile";

/**
 * Which profile this browser is using. Every profile gets the same app;
 * profiles only change whose data is shown.
 */
export function activeProfileId(storage?: Pick<Storage, "getItem">): string {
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

/** Someone who chose "Just look around" on the website: they have a profile of their own and no suite. */
export const isGuest = () => typeof window !== "undefined" && document.documentElement.dataset.lifeosProfile === "none";
