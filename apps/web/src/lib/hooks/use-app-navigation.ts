"use client";

/**
 * Only owner of route/history/scroll restoration; do not duplicate navigation state in UI.
 * See root AGENTS.md and docs/RUNTIME_DATA_FLOW.md for cross-file invariants.
 */
import { preloadLifeOSView } from "@/lib/navigation/view-preload";
import { isDesktop } from "@/lib/hooks/use-desktop";
import { loadPreferences } from "@/lib/preferences/preferences";
import { dropScreenMotion } from "@/lib/pwa/screen-motion";
import { profileLocalStorage, profileSessionStorage } from "@/lib/storage/profile-storage";
import { deviceLinkFromHash } from "@/lib/storage/device-link-code";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { DESTINATIONS, LIFEOS_CORE_VIEW_CHANGED_EVENT, type AppView, type UtdSection } from "@/components/navigation";

const KEY = "lifeos.active-view.v1";
export function resolveUtdTab(value: unknown): "gym" | "hours" | "dining" {
  return value === "gym" || value === "hours" ? value : "dining";
}

/** Map any saved or linked view, including retired ones, to a live screen. */
export function resolveView(value: unknown): AppView {
  if (value === "campus" || value === "utd") return "utd";
  if (value === "gym" || value === "roommates") return "roommates";
  if (value === "todo" || value === "track" || value === "inbox") return "todo";
  if (value === "settings" || value === "home" || value === "tide" || value === "stats") return value;
  // today, week (My Calendar) and more were retired; they open Events.
  return "upcoming";
}
/** Where a fresh launch opens. A reload or a link still returns to its own screen. */
function startScreen() {
  try {
    const { startTab, desktopStartTab } = loadPreferences(profileLocalStorage());
    return DESTINATIONS[isDesktop() ? desktopStartTab : startTab];
  } catch { return DESTINATIONS.calendar; }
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

/** One history owner for both navigation bars; URLs also work without storage. */
export function useAppNavigation() {
  const [activeView, setActiveView] = useState<AppView>("upcoming");
  const [ready, setReady] = useState(false);
  const current = useRef<AppView>("upcoming");
  /** `replace` shows a screen without adding to history, for a swipe that may still be abandoned. */
  const navigate = useCallback((requested: AppView, utdSection?: UtdSection, { replace = false } = {}) => {
    const view = resolveView(requested);
    const section = view === "utd" ? utdSection ?? resolveUtdTab(stored("lifeos.utd-tab.v1")) : null;
    const url = new URL(location.href);
    const isSameView = view === current.current;
    // UTD shortcuts can switch its inner tab even while UTD is already active.
    if (isSameView && (view !== "utd" || !utdSection || url.hash === `#${utdSection}`)) return;
    if (!isSameView) saveScroll(current.current);
    url.searchParams.set("view", view);
    url.hash = section ?? "";
    history[replace ? "replaceState" : "pushState"]({ ...history.state }, "", url);
    if (section && utdSection) save("lifeos.utd-tab.v1", section);
    current.current = view;
    save(KEY, view);
    if (!isSameView) setActiveView(view);
    if (view === "utd") window.dispatchEvent(new Event("lifeos:utd-route"));
  }, []);

  useLayoutEffect(() => {
    // Choosing a profile reloads the document. Leave its URL intact so the selected
    // profile gets its own start tab, and skip mounting a throwaway guest screen.
    if (document.documentElement.hasAttribute("data-lifeos-new")) return;
    const restore = () => {
      const url = new URL(location.href);
      // Restore legacy calendar links and saved sessions to Upcoming.
      const savedView = stored(KEY);
      // Explicit To Do links still work while the list is hidden from the shell.
      const launch = url.searchParams.get("view") === null && savedView === null ? startScreen() : null;
      if (launch?.section) {
        url.hash = launch.section;
        history.replaceState({ ...history.state }, "", url);
      }
      const requested = launch?.view ?? url.searchParams.get("view") ?? savedView;
      const view = requested === "utd" && url.hash === "#upcoming" ? "upcoming" : resolveView(requested);
      // A deep link or reload has no pointer intent to start the nested Gym chunks.
      if (view === "utd" && url.hash === "#gym") preloadLifeOSView("utd", "gym");
      current.current = view;
      save(KEY, view);
      setActiveView(view);
      setReady(true);
    };
    restore();
    const url = new URL(location.href);
    url.searchParams.set("view", current.current);
    const pairingLink = current.current === "settings" && deviceLinkFromHash(url.hash);
    if (current.current !== "utd" && !pairingLink) url.hash = "";
    history.replaceState({ ...history.state }, "", url);
    document.documentElement.dataset.lifeosNavigationManaged = "true";
    const previousRestoration = history.scrollRestoration;
    history.scrollRestoration = "manual";
    const onPageHide = () => saveScroll(current.current);
    const onPop = () => {
      dropScreenMotion();
      saveScroll(current.current);
      restore();
      // Profiles belongs to the screen it was opened on, like when a tab is opened (lifeos-app.tsx).
      window.dispatchEvent(new Event("lifeos:close-profiles"));
      // Browsers skip hashchange when the query changes too, so announce the UTD section here.
      if (current.current === "utd") window.dispatchEvent(new Event("lifeos:utd-route"));
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      delete document.documentElement.dataset.lifeosNavigationManaged;
      history.scrollRestoration = previousRestoration;
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, []);

  const untouched = useRef(true);
  useLayoutEffect(() => {
    if (!ready) return;
    document.documentElement.dataset.lifeosActiveView = activeView;
    window.dispatchEvent(new CustomEvent(LIFEOS_CORE_VIEW_CHANGED_EVENT, { detail: activeView }));
    // Restore position without inheriting smooth scroll from page or system CSS.
    const restore = () => {
      try {
        const [page, workspace] = JSON.parse(stored(`lifeos.scroll:${activeView}`) ?? "[0,0]");
        // A page that just loaded is at the top already. Scrolling there would lay it all out early.
        if (untouched.current && !Number(page) && !Number(workspace)) return;
        window.scrollTo({ top: Number(page) || 0, behavior: "instant" as ScrollBehavior });
        document.querySelector(".workspace")?.scrollTo({ top: Number(workspace) || 0, behavior: "instant" as ScrollBehavior });
      } catch { /* Ignore invalid saved positions. */ }
    };
    // At once, so a screen sliding into view is already in place; again once it has its height.
    restore();
    const frame = requestAnimationFrame(() => { restore(); untouched.current = false; });
    return () => { cancelAnimationFrame(frame); untouched.current = false; };
  }, [activeView, ready]);
  return { activeView, ready, navigate };
}
