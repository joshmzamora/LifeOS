/** Warm secondary view JavaScript without mounting screens or fetching their data. */
import type { AppView, UtdSection } from "@/components/navigation";

/** Background preloads are optional: a missing offline chunk must not cause an unhandled rejection. */
export function settleViewPreload(preload: Promise<unknown>): Promise<void> {
  return preload.then(() => undefined, () => undefined);
}

export function preloadLifeOSView(view: AppView, section?: UtdSection): void {
  switch (view) {
    case "home": void settleViewPreload(import("@/components/home-view")); break;
    case "tide":
      void settleViewPreload(import("@/components/tide-view"));
      void settleViewPreload(import("@/components/tide-ocean"));
      break;
    case "todo": void settleViewPreload(import("@/components/todo-workspace")); break;
    case "roommates": void settleViewPreload(import("@/components/roommates-view")); break;
    case "utd":
      void settleViewPreload(import("@/components/utd-hub"));
      // Start both levels together on Gym/Hours intent rather than waiting
      // for the parent to download, mount and discover its lazy children.
      if (section === "gym") {
        void settleViewPreload(import("@/components/utd-gym-panel"));
        void settleViewPreload(import("@/components/embedded-gym-surface"));
      } else if (section === "hours") {
        void settleViewPreload(import("@/components/utd-hours-panel"));
      }
      break;
    case "settings": void settleViewPreload(import("@/components/settings-view")); break;
    case "stats": void settleViewPreload(import("@/components/pod-stats")); break;
    default: break;
  }
}

// Optional chunks can parse/evaluate during an urgent tab switch. Wait until
// the user has stopped interacting, then warm one destination at a time.
// Never place a forced idle deadline on low-end phones.
const STARTUP_QUIET_MS = 5_000;
const PRELOAD_GAP_MS = 1_500;

export function schedulePrimaryViewPreloads(
  preload: (view: AppView) => void = preloadLifeOSView,
): () => void {
  const views: Array<"roommates" | "utd"> = ["roommates", "utd"];
  let nextView = 0;
  let lastInteraction = Date.now();
  let timer: number | null = null;
  let idle: number | null = null;
  let cancelled = false;

  const clearPending = () => {
    if (timer !== null) window.clearTimeout(timer);
    if (idle !== null) window.cancelIdleCallback?.(idle);
    timer = null;
    idle = null;
  };

  const schedule = (delayMs: number) => {
    if (cancelled || nextView >= views.length || document.visibilityState !== "visible") return;
    clearPending();
    timer = window.setTimeout(() => {
      timer = null;
      if (cancelled || document.visibilityState !== "visible") return;
      const remaining = STARTUP_QUIET_MS - (Date.now() - lastInteraction);
      if (remaining > 0) {
        schedule(remaining);
        return;
      }
      const warm = () => {
        idle = null;
        if (cancelled || document.visibilityState !== "visible") return;
        const remainingQuiet = STARTUP_QUIET_MS - (Date.now() - lastInteraction);
        if (remainingQuiet > 0) {
          schedule(remainingQuiet);
          return;
        }
        preload(views[nextView++]);
        if (nextView < views.length) schedule(PRELOAD_GAP_MS);
      };
      if (typeof window.requestIdleCallback === "function") {
        idle = window.requestIdleCallback(warm);
      } else {
        warm();
      }
    }, delayMs);
  };

  const onInteraction = () => {
    lastInteraction = Date.now();
    schedule(STARTUP_QUIET_MS);
  };
  const onVisibility = () => {
    if (document.visibilityState === "visible") onInteraction();
    else clearPending();
  };

  // The app's initial navigation effect has already resolved before this
  // scheduling hook runs. Subsequent tab changes reset the quiet window.
  window.addEventListener("pointerdown", onInteraction, { passive: true });
  window.addEventListener("keydown", onInteraction);
  window.addEventListener("lifeos:core-view-changed", onInteraction);
  document.addEventListener("visibilitychange", onVisibility);
  schedule(STARTUP_QUIET_MS);

  return () => {
    cancelled = true;
    clearPending();
    window.removeEventListener("pointerdown", onInteraction);
    window.removeEventListener("keydown", onInteraction);
    window.removeEventListener("lifeos:core-view-changed", onInteraction);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
