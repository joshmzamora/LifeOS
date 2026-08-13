"use client";

import { CalendarDays, Inbox, ListTodo, School, Settings } from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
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
const SETTINGS_ITEM = { id: "settings" as const, label: "Settings", icon: Settings };

function readActiveView(): UnifiedView {
  if (document.documentElement.dataset.lifeosUtdView === "true") return "utd";
  const core = document.querySelector<HTMLElement>(".mobile-nav-wrap .primary-nav")?.dataset.activeView;
  if (core === "today" || core === "week" || core === "inbox" || core === "settings") return core;
  return "today";
}

function activateView(view: UnifiedView) {
  if (view === "utd") {
    document.querySelector<HTMLButtonElement>('[data-lifeos-utd-nav="true"]')?.click();
    return;
  }
  const index = CORE_INDEX[view];
  document.querySelector<HTMLButtonElement>(`.mobile-nav-wrap .nav-item[data-index="${index}"]`)?.click();
}

export function UnifiedMobileNavigation() {
  const [utdEnabled, setUtdEnabled] = useState(false);
  const [activeView, setActiveView] = useState<UnifiedView>("today");
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const pointerId = useRef<number | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const items = useMemo(() => utdEnabled
    ? [...BASE_ITEMS, UTD_ITEM, SETTINGS_ITEM]
    : [...BASE_ITEMS, SETTINGS_ITEM], [utdEnabled]);
  const activeIndex = Math.max(0, items.findIndex((item) => item.id === activeView));
  const visualIndex = previewIndex ?? activeIndex;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.lifeosUnifiedMobileNav = "true";
    const sync = () => {
      setUtdEnabled(root.dataset.lifeosUtdEnabled === "true");
      setActiveView(readActiveView());
    };
    const observer = new MutationObserver(sync);
    observer.observe(root, {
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
      observer.disconnect();
      bodyObserver.disconnect();
      delete root.dataset.lifeosUnifiedMobileNav;
    };
  }, []);

  function indexFromX(clientX: number): number {
    const rect = navRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return activeIndex;
    const normalized = Math.min(0.9999, Math.max(0, (clientX - rect.left) / rect.width));
    return Math.min(items.length - 1, Math.floor(normalized * items.length));
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLElement>) {
    if (!event.isPrimary || (event.pointerType !== "touch" && event.pointerType !== "pen")) return;
    pointerId.current = event.pointerId;
    setPreviewIndex(indexFromX(event.clientX));
    try { navRef.current?.setPointerCapture(event.pointerId); } catch { /* optional */ }
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLElement>) {
    if (pointerId.current !== event.pointerId) return;
    setPreviewIndex(indexFromX(event.clientX));
  }

  function handlePointerEnd(event: ReactPointerEvent<HTMLElement>) {
    if (pointerId.current !== event.pointerId) return;
    const selected = indexFromX(event.clientX);
    pointerId.current = null;
    setPreviewIndex(null);
    const next = items[selected]?.id;
    if (next) activateView(next);
    try { navRef.current?.releasePointerCapture(event.pointerId); } catch { /* optional */ }
  }

  const navStyle = {
    "--tab-count": items.length,
    "--active-index": visualIndex,
  } as CSSProperties;

  return (
    <div className={styles.wrap}>
      <nav
        ref={navRef}
        className={styles.nav}
        aria-label="Primary navigation"
        style={navStyle}
        data-previewing={previewIndex !== null}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={() => {
          pointerId.current = null;
          setPreviewIndex(null);
        }}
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
              <Icon aria-hidden="true" size={19} strokeWidth={1.8} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
