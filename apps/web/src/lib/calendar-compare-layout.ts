export const PHONE_COMPARE_QUERY = "(max-width: 720px), (max-width: 1024px) and (max-height: 500px) and (orientation: landscape)";

export function isInstalledPwa(): boolean {
  return typeof window !== "undefined" && (
    document.documentElement.dataset.lifeosStandalone === "true"
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
    || window.matchMedia("(display-mode: standalone)").matches
  );
}

/** Keep the installed phone layout when an iPhone rotates. */
export function usesMobileCalendarCompare(): boolean {
  return window.matchMedia("(max-width: 720px)").matches
    || (isInstalledPwa() && window.matchMedia(PHONE_COMPARE_QUERY).matches);
}
