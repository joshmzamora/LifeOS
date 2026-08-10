"use client";

import { CalendarDays, Inbox, ListTodo, Settings } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";

export type AppView = "today" | "week" | "inbox" | "settings";

const items: Array<{ id: AppView; label: string; icon: typeof ListTodo }> = [
  { id: "today", label: "Today", icon: ListTodo },
  { id: "week", label: "Week", icon: CalendarDays },
  { id: "inbox", label: "Inbox", icon: Inbox },
  { id: "settings", label: "Settings", icon: Settings },
];

const TAB_SCROLL_STORAGE_PREFIX = "lifeos.tab-scroll.v1:";
const ACTIVE_VIEW_STORAGE_KEY = "lifeos.active-view.v1";

interface NavigationProps {
  activeView: AppView;
  onChange(view: AppView): void;
}

interface TabTransition {
  key: number;
  from: number;
  to: number;
}

type LensStyle = CSSProperties & {
  "--lens-from-x": string;
  "--lens-to-x": string;
  "--lens-stretch": string;
};

function standaloneApp(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true";
}

function workspaceElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".workspace");
}

function saveScrollPosition(view: AppView, top: number): void {
  try {
    window.sessionStorage.setItem(`${TAB_SCROLL_STORAGE_PREFIX}${view}`, String(Math.max(0, Math.round(top))));
  } catch {
    // Scroll memory is a convenience; tab navigation should still work without storage.
  }
}

function loadScrollPosition(view: AppView): number {
  try {
    const stored = Number(window.sessionStorage.getItem(`${TAB_SCROLL_STORAGE_PREFIX}${view}`));
    return Number.isFinite(stored) && stored > 0 ? stored : 0;
  } catch {
    return 0;
  }
}

function saveActiveView(view: AppView): void {
  try {
    window.sessionStorage.setItem(ACTIVE_VIEW_STORAGE_KEY, view);
  } catch {
    // View restoration is a convenience; navigation should still work without storage.
  }
}

function loadActiveView(): AppView | null {
  try {
    const stored = window.sessionStorage.getItem(ACTIVE_VIEW_STORAGE_KEY);
    return items.some((item) => item.id === stored) ? stored as AppView : null;
  } catch {
    return null;
  }
}

function restoreViewScroll(view: AppView): void {
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      const nextWorkspace = workspaceElement();
      if (!nextWorkspace) return;
      nextWorkspace.scrollTo({ top: loadScrollPosition(view), behavior: "auto" });
    });
  });
}

function dismissSoftwareKeyboard(): void {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return;
  if (active.matches("input, textarea, select, [contenteditable='true']")) active.blur();
}

function scrollCurrentTabToTop(): void {
  const workspace = workspaceElement();
  if (!workspace) return;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  workspace.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
}

export function Navigation({ activeView, onChange }: NavigationProps) {
  const [transition, setTransition] = useState<TabTransition | null>(null);
  const clearTransitionTimer = useRef<number | null>(null);
  const transitionKey = useRef(0);
  const restoredInitialView = useRef(false);

  useEffect(() => {
    if (restoredInitialView.current || !standaloneApp()) return;
    restoredInitialView.current = true;
    const storedView = loadActiveView();
    if (!storedView || storedView === activeView) return;
    onChange(storedView);
    restoreViewScroll(storedView);
  }, [activeView, onChange]);

  useEffect(() => () => {
    if (clearTransitionTimer.current !== null) {
      window.clearTimeout(clearTransitionTimer.current);
    }
  }, []);

  function selectView(nextView: AppView) {
    const nativeTabs = standaloneApp();

    if (nextView === activeView) {
      if (nativeTabs) {
        saveActiveView(nextView);
        dismissSoftwareKeyboard();
        scrollCurrentTabToTop();
      }
      return;
    }

    const currentWorkspace = workspaceElement();
    if (nativeTabs && currentWorkspace) saveScrollPosition(activeView, currentWorkspace.scrollTop);
    if (nativeTabs) {
      saveActiveView(nextView);
      dismissSoftwareKeyboard();
    }

    const from = Math.max(0, items.findIndex((item) => item.id === activeView));
    const to = Math.max(0, items.findIndex((item) => item.id === nextView));

    if (clearTransitionTimer.current !== null) {
      window.clearTimeout(clearTransitionTimer.current);
    }

    transitionKey.current += 1;
    setTransition({ key: transitionKey.current, from, to });
    clearTransitionTimer.current = window.setTimeout(() => {
      setTransition(null);
      clearTransitionTimer.current = null;
    }, 540);

    onChange(nextView);

    if (nativeTabs) restoreViewScroll(nextView);
  }

  const lensStyle: LensStyle | undefined = transition
    ? {
        "--lens-from-x": `${transition.from * 100}%`,
        "--lens-to-x": `${transition.to * 100}%`,
        "--lens-stretch": String(1.08 + Math.abs(transition.to - transition.from) * 0.12),
      }
    : undefined;

  return (
    <nav
      className="primary-nav"
      data-active-view={activeView}
      data-transitioning={transition ? "true" : "false"}
      aria-label="Primary navigation"
    >
      {transition && (
        <span
          className="mobile-nav-transition-lens"
          key={transition.key}
          style={lensStyle}
          aria-hidden="true"
        />
      )}
      {items.map((item, index) => {
        const Icon = item.icon;
        const active = activeView === item.id;
        return (
          <button
            className="nav-item"
            data-active={active}
            data-index={index}
            key={item.id}
            onClick={() => selectView(item.id)}
            type="button"
            aria-current={active ? "page" : undefined}
          >
            <Icon aria-hidden="true" size={19} strokeWidth={1.8} />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
