"use client";

/**
 * Only owner of route/history/scroll restoration; do not duplicate navigation state in UI.
 * See root AGENTS.md and docs/RUNTIME_DATA_FLOW.md for cross-file invariants.
 */
import { profileSessionStorage } from "@/lib/storage/profile-storage";
import { deviceLinkFromHash } from "@/lib/storage/device-link-code";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { LIFEOS_CORE_NAVIGATE_EVENT, LIFEOS_CORE_VIEW_CHANGED_EVENT, type AppView, type UtdSection } from "@/components/navigation";

const KEY = "lifeos.active-view.v1";
export function resolveUtdTab(value: unknown): "gym" | "hours" | "dining" {
  return value === "gym" || value === "hours" ? value : "dining";
}

export function resolveView(value: unknown): AppView {
  if (value === "today" || value === "week") return "upcoming";
  if (value === "campus") return "utd";
  if (value === "gym") return "roommates";
  if (value === "track" || value === "inbox") return "todo";
  return ["week", "upcoming", "todo", "roommates", "utd", "more", "settings"].includes(String(value)) ? value as AppView : "upcoming";
}
function stored(key: string): string | null {
  try { return profileSessionStorage().getItem(key); } catch { return null; }
}
function save(key: string, value: string) {
  try { profileSessionStorage().setItem(key, value); } catch { /* Optional session memory. */ }
}
function saveScroll(view: AppView) {
  save(`lifeos.scroll:${view}`, JSON.stringify([window.scrollY, document.querySelector(".workspace")?.scrollTop ?? 0]));
}

/** Pages opened from More; everything else is a dock destination. */
const SUBPAGES = new Set<AppView>(["settings", "roommates"]);
type NavigationMotion = "push" | "pop" | null;

function navigationMotion(from: AppView, to: AppView): NavigationMotion {
  const depth = (view: AppView) => (SUBPAGES.has(view) ? 1 : 0);
  return depth(to) > depth(from) ? "push" : depth(to) < depth(from) ? "pop" : null;
}

/**
 * Phone navigation motion: More → Settings slides in like an iOS push and going
 * back slides it out. Dock switches stay instant, as on iOS. The page animates as the
 * `lifeos-page` view-transition group (mobile.css); the dock stays still.
 * The installed-app edge-back gesture (native-app-chrome-runtime.ts) already
 * animates the page, so it sets `data-lifeos-nav-transition="gesture"` to skip
 * this once.
 */
function withNavigationMotion(from: AppView, to: AppView, update: () => void) {
  const root = document.documentElement;
  const start = (document as Document & { startViewTransition?: (callback: () => void) => { finished: Promise<void> } }).startViewTransition;
  if (root.dataset.lifeosNavTransition === "gesture") {
    delete root.dataset.lifeosNavTransition;
    update();
    return;
  }
  const motion = navigationMotion(from, to);
  if (!motion || !start || document.visibilityState !== "visible"
    || !window.matchMedia("(max-width: 1024px) and (prefers-reduced-motion: no-preference)").matches) {
    update();
    return;
  }
  root.dataset.lifeosNavTransition = motion;
  try {
    const transition = start.call(document, () => flushSync(update));
    void transition.finished.finally(() => {
      if (root.dataset.lifeosNavTransition === motion) delete root.dataset.lifeosNavTransition;
    });
  } catch {
    delete root.dataset.lifeosNavTransition;
    update();
  }
}

/** One history owner for both navigation bars; URLs also work without storage. */
export function useAppNavigation() {
  const [activeView, setActiveView] = useState<AppView>("upcoming");
  const [ready, setReady] = useState(false);
  const current = useRef<AppView>("upcoming");
  const navigate = useCallback((requested: AppView, utdSection?: UtdSection) => {
    const view = resolveView(requested);
    const section = view === "utd" ? utdSection ?? resolveUtdTab(stored("lifeos.utd-tab.v1")) : null;
    const url = new URL(location.href);
    const isSameView = view === current.current;
    // UTD shortcuts can switch its inner tab even while UTD is already active.
    if (isSameView && (view !== "utd" || !utdSection || url.hash === `#${utdSection}`)) return;
    if (!isSameView) saveScroll(current.current);
    url.searchParams.set("view", view);
    url.hash = section ?? "";
    history.pushState({ ...history.state }, "", url);
    if (section && utdSection) save("lifeos.utd-tab.v1", section);
    const previous = current.current;
    current.current = view;
    save(KEY, view);
    if (!isSameView) withNavigationMotion(previous, view, () => setActiveView(view));
    if (view === "utd") window.dispatchEvent(new Event("lifeos:utd-route"));
  }, []);

  useLayoutEffect(() => {
    const restore = (animate: boolean) => {
      const url = new URL(location.href);
      // Restore legacy calendar links and saved sessions to Upcoming.
      const savedView = stored(KEY);
      const requested = url.searchParams.get("view") ?? (savedView === "week" ? "upcoming" : savedView);
      const view = requested === "utd" && url.hash === "#upcoming" ? "upcoming" : resolveView(requested);
      const previous = current.current;
      current.current = view;
      save(KEY, view);
      if (animate) withNavigationMotion(previous, view, () => setActiveView(view));
      else setActiveView(view);
      setReady(true);
    };
    restore(false);
    const url = new URL(location.href);
    url.searchParams.set("view", current.current);
    const pairingLink = current.current === "settings" && deviceLinkFromHash(url.hash);
    if (current.current !== "utd" && !pairingLink) url.hash = "";
    history.replaceState({ ...history.state }, "", url);
    document.documentElement.dataset.lifeosNavigationManaged = "true";
    const previousRestoration = history.scrollRestoration;
    history.scrollRestoration = "manual";
    const onNavigate = (event: Event) => navigate((event as CustomEvent<AppView>).detail);
    const onPageHide = () => saveScroll(current.current);
    const onPop = () => { saveScroll(current.current); restore(true); };
    window.addEventListener("popstate", onPop);
    window.addEventListener(LIFEOS_CORE_NAVIGATE_EVENT, onNavigate);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      delete document.documentElement.dataset.lifeosNavigationManaged;
      history.scrollRestoration = previousRestoration;
      window.removeEventListener("popstate", onPop);
      window.removeEventListener(LIFEOS_CORE_NAVIGATE_EVENT, onNavigate);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [navigate]);

  useLayoutEffect(() => {
    if (!ready) return;
    document.documentElement.dataset.lifeosActiveView = activeView;
    window.dispatchEvent(new CustomEvent(LIFEOS_CORE_VIEW_CHANGED_EVENT, { detail: activeView }));
    // Restore position without inheriting smooth scroll from page or system CSS.
    // A navigation frame should never animate the old screen into the new one.
    const frame = requestAnimationFrame(() => {
      try {
        const [page, workspace] = JSON.parse(stored(`lifeos.scroll:${activeView}`) ?? "[0,0]");
        window.scrollTo({ top: Number(page) || 0, behavior: "instant" as ScrollBehavior });
        document.querySelector(".workspace")?.scrollTo({ top: Number(workspace) || 0, behavior: "instant" as ScrollBehavior });
      } catch { /* Ignore invalid saved positions. */ }
    });
    return () => cancelAnimationFrame(frame);
  }, [activeView, ready]);
  return { activeView, ready, navigate };
}
