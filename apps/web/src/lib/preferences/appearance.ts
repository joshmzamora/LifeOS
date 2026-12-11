import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { dallasSolarTheme } from "./solar-appearance";
export type LifeOSAppearance = "sunset" | "system" | "light" | "dark";

export const APPEARANCE_STORAGE_KEY = "lifeos.appearance.v1";
export const APPEARANCE_CHANGE_EVENT = "lifeos:appearance-change";
export const APPEARANCE_RESOLVED_EVENT = "lifeos:appearance-resolved";

const THEME_COLORS = {
  light: "#f2f3f6",
  dark: "#0b0b0d",
} as const;

export function normalizeAppearance(value: unknown): LifeOSAppearance {
  return value === "light" || value === "dark" || value === "system" || value === "sunset" ? value : "sunset";
}

export function loadAppearance(storage: Pick<Storage, "getItem">): LifeOSAppearance {
  try {
    return normalizeAppearance(storage.getItem(APPEARANCE_STORAGE_KEY));
  } catch {
    return "sunset";
  }
}

export function resolvedAppearance(
  appearance: LifeOSAppearance,
  prefersDark: boolean,
  now: Date = new Date(),
): "light" | "dark" {
  if (appearance === "sunset") return dallasSolarTheme(now);
  return appearance === "system" ? (prefersDark ? "dark" : "light") : appearance;
}

export function applyAppearance(appearance: LifeOSAppearance): "light" | "dark" {
  const root = document.documentElement;
  const applied = resolvedAppearance(
    appearance,
    window.matchMedia("(prefers-color-scheme: dark)").matches,
  );

  root.dataset.lifeosAppearance = appearance;
  root.dataset.lifeosTheme = applied;
  root.style.colorScheme = applied;

  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  themeMeta?.setAttribute("content", THEME_COLORS[applied]);
  return applied;
}

export function saveAppearance(appearance: LifeOSAppearance): void {
  try {
    profileLocalStorage().setItem(APPEARANCE_STORAGE_KEY, appearance);
  } catch {
    // Appearance still applies for the current page when storage is unavailable.
  }
  applyAppearance(appearance);
  window.dispatchEvent(new CustomEvent<LifeOSAppearance>(APPEARANCE_CHANGE_EVENT, { detail: appearance }));
}
