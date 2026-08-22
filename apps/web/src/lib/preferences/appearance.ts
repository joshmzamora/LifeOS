export type LifeOSAppearance = "system" | "light" | "dark";

export const APPEARANCE_STORAGE_KEY = "lifeos.appearance.v1";
export const APPEARANCE_CHANGE_EVENT = "lifeos:appearance-change";

export function normalizeAppearance(value: unknown): LifeOSAppearance {
  return value === "light" || value === "dark" || value === "system" ? value : "system";
}

export function loadAppearance(storage: Pick<Storage, "getItem">): LifeOSAppearance {
  try {
    return normalizeAppearance(storage.getItem(APPEARANCE_STORAGE_KEY));
  } catch {
    return "system";
  }
}

export function resolvedAppearance(
  appearance: LifeOSAppearance,
  prefersDark: boolean,
): "light" | "dark" {
  return appearance === "system" ? (prefersDark ? "dark" : "light") : appearance;
}

export function applyAppearance(appearance: LifeOSAppearance): "light" | "dark" {
  const root = document.documentElement;
  const resolved = resolvedAppearance(
    appearance,
    window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  const outlookPhone = root.dataset.lifeosStandalone === "true"
    && window.matchMedia("(max-width: 720px)").matches;
  const applied = outlookPhone ? "dark" : resolved;

  root.dataset.lifeosAppearance = appearance;
  root.dataset.lifeosTheme = applied;
  root.style.colorScheme = applied;

  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  themeMeta?.setAttribute("content", applied === "dark" ? "#202020" : "#f4f1e8");
  return applied;
}

export function saveAppearance(appearance: LifeOSAppearance): void {
  try {
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, appearance);
  } catch {
    // Appearance still applies for the current page when storage is unavailable.
  }
  applyAppearance(appearance);
  window.dispatchEvent(new CustomEvent<LifeOSAppearance>(APPEARANCE_CHANGE_EVENT, { detail: appearance }));
}
