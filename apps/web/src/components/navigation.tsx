"use client";

import { CalendarClock, CalendarDays, Dumbbell, LayoutGrid, ListChecks, School } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import styles from "./navigation-simple.module.css";

export type AppView =
  | "week"
  | "upcoming"
  | "todo"
  | "gym"
  | "utd"
  | "more"
  | "track"
  | "inbox"
  | "settings";

export const LIFEOS_CORE_NAVIGATE_EVENT = "lifeos:navigate-core";
export const LIFEOS_CORE_VIEW_CHANGED_EVENT = "lifeos:core-view-changed";

const ITEMS: Array<{ id: AppView; label: string; icon: typeof CalendarDays }> = [
  { id: "week", label: "Calendar", icon: CalendarDays },
  { id: "upcoming", label: "Upcoming", icon: CalendarClock },
  { id: "todo", label: "To Do", icon: ListChecks },
  { id: "gym", label: "Gym", icon: Dumbbell },
  { id: "utd", label: "UTD", icon: School },
  { id: "more", label: "More", icon: LayoutGrid },
];

const SECONDARY_VIEWS: AppView[] = ["track", "inbox", "settings"];
const LEGACY_VIEW_REDIRECTS: Record<string, AppView> = {
  today: "week",
  campus: "utd",
};

const TAB_SCROLL_STORAGE_PREFIX = "lifeos.tab-scroll.v1:";
const ACTIVE_VIEW_STORAGE_KEY = "lifeos.active-view.v1";

interface NavigationProps {
  activeView: AppView;
  onChange(view: AppView): void;
}

function standaloneApp(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true";
}

function phoneApp(): boolean {
  return standaloneApp() && window.matchMedia("(max-width: 720px)").matches;
}

function workspaceElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".workspace");
}

function saveScrollPosition(view: AppView, top: number): void {
  try {
    window.sessionStorage.setItem(`${TAB_SCROLL_STORAGE_PREFIX}${view}`, String(Math.max(0, Math.round(top))));
  } catch {
    // Scroll memory is optional.
  }
}

function loadScrollPosition(view: AppView): number {
  try {
    const value = Number(window.sessionStorage.getItem(`${TAB_SCROLL_STORAGE_PREFIX}${view}`));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function saveActiveView(view: AppView): void {
  try {
    window.sessionStorage.setItem(ACTIVE_VIEW_STORAGE_KEY, view);
  } catch {
    // View restoration is optional.
  }
}

function loadActiveView(): AppView | null {
  try {
    const value = window.sessionStorage.getItem(ACTIVE_VIEW_STORAGE_KEY);
    const migrated = value ? LEGACY_VIEW_REDIRECTS[value] : undefined;
    if (migrated) {
      window.sessionStorage.setItem(ACTIVE_VIEW_STORAGE_KEY, migrated);
      return migrated;
    }
    return ITEMS.some((item) => item.id === value) || SECONDARY_VIEWS.includes(value as AppView)
      ? value as AppView
      : null;
  } catch {
    return phoneApp() ? "week" : null;
  }
}

function restoreScroll(view: AppView): void {
  window.requestAnimationFrame(() => {
    const workspace = workspaceElement();
    if (workspace) workspace.scrollTo({ top: loadScrollPosition(view), behavior: "auto" });
  });
}

function isAppView(value: unknown): value is AppView {
  return typeof value === "string" && (
    ITEMS.some((item) => item.id === value) ||
    SECONDARY_VIEWS.includes(value as AppView) ||
    value in LEGACY_VIEW_REDIRECTS
  );
}

function currentView(value: string): AppView {
  return LEGACY_VIEW_REDIRECTS[value] ?? value as AppView;
}

export function Navigation({ activeView, onChange }: NavigationProps) {
  const restored = useRef(false);

  const selectView = useCallback((nextView: AppView, scrollSameView = true) => {
    if (nextView === activeView) {
      if (scrollSameView) workspaceElement()?.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    if (standaloneApp()) {
      const workspace = workspaceElement();
      if (workspace) saveScrollPosition(activeView, workspace.scrollTop);
      saveActiveView(nextView);
      const activeElement = document.activeElement;
      if (activeElement instanceof HTMLElement && activeElement.matches("input, textarea, select, [contenteditable='true']")) {
        activeElement.blur();
      }
    }

    onChange(nextView);
    if (standaloneApp()) restoreScroll(nextView);
  }, [activeView, onChange]);

  useEffect(() => {
    if (restored.current || !standaloneApp()) return;
    restored.current = true;
    const stored = loadActiveView();
    if (!stored || stored === activeView) return;
    selectView(stored, false);
  }, [activeView, selectView]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.lifeosActiveView = activeView;
    window.dispatchEvent(new CustomEvent<AppView>(LIFEOS_CORE_VIEW_CHANGED_EVENT, { detail: activeView }));

    const navigate: EventListener = (event) => {
      const nextView = (event as CustomEvent<unknown>).detail;
      if (isAppView(nextView)) selectView(currentView(nextView));
    };
    window.addEventListener(LIFEOS_CORE_NAVIGATE_EVENT, navigate);
    return () => {
      window.removeEventListener(LIFEOS_CORE_NAVIGATE_EVENT, navigate);
      if (root.dataset.lifeosActiveView === activeView) delete root.dataset.lifeosActiveView;
    };
  }, [activeView, selectView]);

  return (
    <nav className={`${styles.nav} primary-nav`} aria-label="Primary navigation" data-active-view={activeView}>
      {ITEMS.map((item, index) => {
        const Icon = item.icon;
        const active = item.id === activeView || (item.id === "more" && SECONDARY_VIEWS.includes(activeView));
        return (
          <button
            key={item.id}
            type="button"
            className={`${styles.item} nav-item`}
            data-index={index}
            data-view={item.id}
            data-active={active}
            aria-current={active ? "page" : undefined}
            onClick={() => selectView(item.id)}
          >
            <Icon aria-hidden="true" size={19} strokeWidth={1.9} />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
