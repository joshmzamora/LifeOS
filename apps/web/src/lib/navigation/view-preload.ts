/** Warm secondary view JavaScript without mounting screens or fetching their data. */
import type { TabKey } from "@/lib/preferences/preferences";
import type { AppView, UtdSection } from "@/components/navigation";

/** Background preloads are optional: a missing offline chunk must not cause an unhandled rejection. */
export function settleViewPreload(preload: Promise<unknown>): Promise<void> {
  return preload.then(() => undefined, () => undefined);
}

/** Touch, focus, routing, and React can all request the same screen in a
 * single gesture. Share the module promise, never a mounted view or its data.
 * A missing chunk offline must be retried once the connection comes back. */
export function shareViewLoad<T>(load: () => Promise<T>) {
  let pending: Promise<T> | undefined;
  return () => {
    if (!pending) {
      pending = load();
      void pending.catch(() => { pending = undefined; });
    }
    return pending;
  };
}

// Keep exactly one import site per screen. Separate imports in the preloader
// and next/dynamic can produce different chunks for the same view in production.
export const viewLoaders = {
  HomeView: shareViewLoad(() => import("@/components/home-view")),
  RoommatesView: shareViewLoad(() => import("@/components/roommates-view")),
  DhwMenuPanel: shareViewLoad(() => import("@/components/utd-dining-panel")),
  UtdHub: shareViewLoad(() => import("@/components/utd-hub")),
  RcwGymPanel: shareViewLoad(() => import("@/components/utd-gym-panel")),
  GymSurface: shareViewLoad(() => import("@/components/gym-surface")),
  UtdHoursPanel: shareViewLoad(() => import("@/components/utd-hours-panel")),
  TodoWorkspace: shareViewLoad(() => import("@/components/todo-workspace")),
  TodoTaskActions: shareViewLoad(() => import("@/components/todo-task-actions")),
  TodoDocumentEditor: shareViewLoad(() => import("@/components/todo-document-editor")),
  TrackerDashboardV2: shareViewLoad(() => import("@/components/tracker-dashboard-v2")),
  AddItemSheet: shareViewLoad(() => import("@/components/add-item-sheet")),
  TideOcean: shareViewLoad(() => import("@/components/tide-ocean")),
  TideView: shareViewLoad(() => import("@/components/tide-view")),
  SettingsView: shareViewLoad(() => import("@/components/settings-view")),
  PodStatsView: shareViewLoad(() => import("@/components/pod-stats")),
};

export function preloadLifeOSView(view: AppView, section?: UtdSection): void {
  switch (view) {
    case "home": void settleViewPreload(viewLoaders.HomeView()); break;
    case "tide":
      void settleViewPreload(viewLoaders.TideView());
      void settleViewPreload(viewLoaders.TideOcean());
      break;
    case "todo": void settleViewPreload(viewLoaders.TodoWorkspace()); break;
    case "roommates": void settleViewPreload(viewLoaders.RoommatesView()); break;
    case "utd":
      void settleViewPreload(viewLoaders.UtdHub());
      // Start both levels together on campus intent rather than waiting
      // for the parent to download, mount and discover its lazy children.
      if (section === "gym") {
        void settleViewPreload(viewLoaders.RcwGymPanel());
      } else if (section === "hours") {
        void settleViewPreload(viewLoaders.UtdHoursPanel());
      } else {
        void settleViewPreload(viewLoaders.DhwMenuPanel());
      }
      break;
    case "settings": void settleViewPreload(viewLoaders.SettingsView()); break;
    case "stats": void settleViewPreload(viewLoaders.PodStatsView()); break;
    default: break;
  }
}

function savingData() {
  return (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
}

/** Start code loading during the press. Click still owns navigation, haptics
 * and edits, so a scroll, drag away or long press cannot activate a tool. */
export function prepareOnPress(prepare: () => void) {
  return {
    onPointerDownCapture(event: { button: number; isPrimary: boolean; currentTarget: Element }) {
      if (event.button === 0 && event.isPrimary && !event.currentTarget.matches(":disabled") && !savingData()) prepare();
    },
    onKeyDownCapture(event: { key: string; repeat: boolean }) {
      if (!event.repeat && (event.key === "Enter" || event.key === " ") && !savingData()) prepare();
    },
  };
}

// These tools are never part of the idle tab queue. A shortcut to a workout
// can load the parent screen and the log in parallel.
export const pressFor = {
  gymLog: prepareOnPress(() => { void settleViewPreload(viewLoaders.GymSurface()); }),
  workout: prepareOnPress(() => {
    preloadLifeOSView("utd", "gym");
    void settleViewPreload(viewLoaders.GymSurface());
  }),
  task: prepareOnPress(() => { void settleViewPreload(viewLoaders.TodoTaskActions()); }),
  add: prepareOnPress(() => { void settleViewPreload(viewLoaders.AddItemSheet()); }),
  document: prepareOnPress(() => { void settleViewPreload(viewLoaders.TodoDocumentEditor()); }),
  track: prepareOnPress(() => { void settleViewPreload(viewLoaders.TrackerDashboardV2()); }),
};

// Optional chunks can parse/evaluate during an urgent tab switch. Wait until
// the user has stopped interacting, then warm one destination at a time.
// Never place a forced idle deadline on low-end phones.
const STARTUP_QUIET_MS = 500;
const PRELOAD_GAP_MS = 850;

export function schedulePrimaryViewPreloads(
  tabs: readonly TabKey[],
  preload: (view: AppView, section?: UtdSection) => void = preloadLifeOSView,
  isCurrent?: (view: AppView, section?: UtdSection) => boolean,
): () => void {
  if (savingData()) return () => {};
  // The dock is already usable. Prepare only configured destinations and share
  // the campus import between Gym and Dining. Never mount a screen or fetch data.
  const views: [AppView, UtdSection?][] = [];
  for (const tab of tabs) {
    if (tab === "home") views.push(["home"]);
    if (tab === "hours") views.push(["utd", "hours"]);
    if (tab === "settings") views.push(["settings"]);
    if (tab === "gym") views.push(["utd", "gym"]);
    if (tab === "dining") views.push(["utd", "dining"]);
    if (tab === "chores") views.push(["roommates"]);
    if (tab === "todo") views.push(["todo"]);
  }
  if (!views.length) return () => {};
  let nextView = 0;
  let lastInteraction = Date.now();
  let nextAllowed = 0;
  let timer: number | null = null;
  let idle: number | null = null;
  let cancelled = false;

  const clearPending = () => {
    if (timer !== null) window.clearTimeout(timer);
    if (idle !== null) window.cancelIdleCallback?.(idle);
    timer = null;
    idle = null;
  };

  const remainingDelay = () => Math.max(nextAllowed, lastInteraction + STARTUP_QUIET_MS) - Date.now();
  const schedule = (delayMs: number) => {
    if (cancelled || nextView >= views.length || document.visibilityState !== "visible") return;
    clearPending();
    timer = window.setTimeout(() => {
      timer = null;
      if (cancelled || document.visibilityState !== "visible") return;
      const remaining = remainingDelay();
      if (remaining > 0) {
        schedule(remaining);
        return;
      }
      const warm = () => {
        idle = null;
        if (cancelled || document.visibilityState !== "visible") return;
        const remainingQuiet = remainingDelay();
        if (remainingQuiet > 0) {
          schedule(remainingQuiet);
          return;
        }
        // A screen opened while we waited is already loading. Spend this slot
        // on the next configured destination, including a different UTD section.
        while (nextView < views.length && isCurrent?.(...views[nextView])) nextView++;
        if (nextView === views.length) return cancel();
        preload(...views[nextView++]);
        nextAllowed = Date.now() + PRELOAD_GAP_MS;
        if (nextView < views.length) schedule(PRELOAD_GAP_MS);
        else cancel();
      };
      if (typeof window.requestIdleCallback === "function") {
        idle = window.requestIdleCallback(warm);
      } else {
        warm();
      }
    }, delayMs);
  };

  // Capture nested scrollers and momentum without allocating a timer per frame.
  const markActivity = () => { lastInteraction = Date.now(); };
  const onInteraction = () => {
    markActivity();
    schedule(STARTUP_QUIET_MS);
  };
  const onVisibility = () => {
    if (document.visibilityState === "visible") onInteraction();
    else clearPending();
  };

  // The app's initial navigation effect has already resolved before this
  // scheduling hook runs. Subsequent tab changes reset the quiet window.
  window.addEventListener("scroll", markActivity, { passive: true, capture: true });
  window.addEventListener("pointerdown", onInteraction, { passive: true });
  window.addEventListener("keydown", onInteraction);
  window.addEventListener("lifeos:core-view-changed", onInteraction);
  document.addEventListener("visibilitychange", onVisibility);
  schedule(STARTUP_QUIET_MS);

  function cancel() {
    cancelled = true;
    window.removeEventListener("scroll", markActivity, true);
    clearPending();
    window.removeEventListener("pointerdown", onInteraction);
    window.removeEventListener("keydown", onInteraction);
    window.removeEventListener("lifeos:core-view-changed", onInteraction);
    document.removeEventListener("visibilitychange", onVisibility);
  }
  return cancel;
}
