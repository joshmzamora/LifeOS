"use client";

import { CalendarDays, Inbox, ListTodo, School, Settings } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import styles from "./unified-mobile-navigation.module.css";

type UnifiedView = "today" | "week" | "inbox" | "utd" | "settings";

const CORE_INDEX: Record<Exclude<UnifiedView, "utd">, number> = {
  today: 0,
  week: 1,
  inbox: 2,
  settings: 3,
};

const BASE_ITEMS = [
  { id: "today" as const, label: "Today", icon: ListTodo },
  { id: "week" as const, label: "Week", icon: CalendarDays },
  { id: "inbox" as const, label: "Inbox", icon: Inbox },
];
const UTD_ITEM = { id: "utd" as const, label: "UTD", icon: School };
const SETTINGS_ITEM = { id: "settings" as const, label: "More", icon: Settings };

function readActiveView(): UnifiedView {
  if (document.documentElement.dataset.lifeosUtdView === "true") return "utd";
  const core = document.querySelector<HTMLElement>(".mobile-nav-wrap .primary-nav")?.dataset.activeView;
  if (core === "today" || core === "week" || core === "inbox" || core === "settings") return core;
  return "today";
}

function activateView(view: UnifiedView): void {
  if (view === "utd") {
    document.querySelector<HTMLButtonElement>('[data-lifeos-utd-nav="true"]')?.click();
    return;
  }
  document.querySelector<HTMLButtonElement>(`.mobile-nav-wrap .nav-item[data-index="${CORE_INDEX[view]}"]`)?.click();
}

function shouldIgnoreSwipe(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true;
  return Boolean(target.closest(
    "button, a, input, select, textarea, [role='button'], [contenteditable='true'], .day-strip, .task-list > li, .inbox-list > li, .timeline-item, [data-work-session-id]",
  ));
}

export function UnifiedMobileNavigation() {
  const navRef = useRef<HTMLElement | null>(null);
  const [utdEnabled, setUtdEnabled] = useState(false);
  const [activeView, setActiveView] = useState<UnifiedView>("today");
  const items = useMemo(() => utdEnabled
    ? [...BASE_ITEMS, UTD_ITEM, SETTINGS_ITEM]
    : [...BASE_ITEMS, SETTINGS_ITEM], [utdEnabled]);
  const activeIndex = Math.max(0, items.findIndex((item) => item.id === activeView));
  const navStyle = {
    "--tab-count": items.length,
    "--active-index": activeIndex,
  } as CSSProperties;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.lifeosUnifiedMobileNav = "true";

    const sync = () => {
      setUtdEnabled(root.dataset.lifeosUtdEnabled === "true");
      setActiveView(readActiveView());
    };

    const rootObserver = new MutationObserver(sync);
    rootObserver.observe(root, {
      attributes: true,
      attributeFilter: ["data-lifeos-utd-enabled", "data-lifeos-utd-view"],
    });

    const bodyObserver = new MutationObserver(sync);
    bodyObserver.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-active-view", "data-active"],
    });

    sync();
    return () => {
      rootObserver.disconnect();
      bodyObserver.disconnect();
      delete root.dataset.lifeosUnifiedMobileNav;
    };
  }, []);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;

    const blockSelection = (event: Event) => event.preventDefault();
    const selectionTouchesNav = (node: Node | null) => {
      if (!node) return false;
      const element = node instanceof Element ? node : node.parentElement;
      return Boolean(element && nav.contains(element));
    };
    const clearNavSelection = () => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return;
      if (selectionTouchesNav(selection.anchorNode) || selectionTouchesNav(selection.focusNode)) {
        selection.removeAllRanges();
      }
    };

    nav.addEventListener("selectstart", blockSelection);
    document.addEventListener("selectionchange", clearNavSelection);
    return () => {
      nav.removeEventListener("selectstart", blockSelection);
      document.removeEventListener("selectionchange", clearNavSelection);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const media = window.matchMedia("(max-width: 720px)");
    if (!media.matches || document.documentElement.dataset.lifeosStandalone !== "true") return;

    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;
    let startedAt = 0;

    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || (event.pointerType !== "touch" && event.pointerType !== "pen")) return;
      if (event.clientX < 24 || event.clientX > window.innerWidth - 24) return;
      if (shouldIgnoreSwipe(event.target)) return;
      if (!(event.target instanceof Element) || !event.target.closest(".workspace")) return;
      pointerId = event.pointerId;
      startX = lastX = event.clientX;
      startY = lastY = event.clientY;
      startedAt = event.timeStamp;
    };

    const onPointerMove = (event: PointerEvent) => {
      if (pointerId !== event.pointerId) return;
      lastX = event.clientX;
      lastY = event.clientY;
    };

    const finish = (event: PointerEvent) => {
      if (pointerId !== event.pointerId) return;
      const dx = lastX - startX;
      const dy = lastY - startY;
      const elapsed = Math.max(1, event.timeStamp - startedAt);
      pointerId = null;

      const horizontal = Math.abs(dx) > 68 && Math.abs(dx) > Math.abs(dy) * 1.35;
      const quickFlick = Math.abs(dx) > 42 && Math.abs(dx / elapsed) > 0.42 && Math.abs(dx) > Math.abs(dy) * 1.5;
      if (!horizontal && !quickFlick) return;

      const current = readActiveView();
      const index = items.findIndex((item) => item.id === current);
      if (index < 0) return;
      const nextIndex = dx < 0 ? index + 1 : index - 1;
      const next = items[nextIndex]?.id;
      if (next) activateView(next);
    };

    const cancel = () => { pointerId = null; };
    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    document.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerup", finish, { passive: true });
    document.addEventListener("pointercancel", cancel, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerup", finish);
      document.removeEventListener("pointercancel", cancel);
    };
  }, [items]);

  return (
    <div className={styles.wrap}>
      <nav
        ref={navRef}
        className={styles.nav}
        aria-label="Primary navigation"
        style={navStyle}
        onContextMenu={(event) => event.preventDefault()}
        onDragStart={(event) => event.preventDefault()}
        onPointerDown={() => window.getSelection()?.removeAllRanges()}
      >
        <span className={styles.glass} aria-hidden="true" />
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={styles.item}
              data-active={active}
              aria-current={active ? "page" : undefined}
              onClick={() => activateView(item.id)}
            >
              <Icon aria-hidden="true" size={20} strokeWidth={active ? 2.1 : 1.8} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
