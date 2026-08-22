"use client";

import { CalendarDays, Dumbbell, Inbox, ListChecks, ListTodo, MoreHorizontal, NotebookPen, School, Settings, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import styles from "./unified-mobile-navigation.module.css";

type UnifiedView = "today" | "todo" | "week" | "inbox" | "utd" | "gym" | "notes" | "settings";
type PrimaryView = "today" | "todo" | "week" | "more";

const CORE_INDEX: Record<Exclude<UnifiedView, "utd" | "gym" | "notes">, number> = {
  today: 0,
  todo: 1,
  week: 2,
  inbox: 3,
  settings: 4,
};

const ITEMS = [
  { id: "today" as const, label: "Today", icon: ListTodo },
  { id: "todo" as const, label: "To Do", icon: ListChecks },
  { id: "week" as const, label: "Week", icon: CalendarDays },
  { id: "more" as const, label: "More", icon: MoreHorizontal },
];

function readActiveView(): UnifiedView {
  if (document.documentElement.dataset.lifeosNotesView === "true") return "notes";
  if (document.documentElement.dataset.lifeosGymView === "true") return "gym";
  if (document.documentElement.dataset.lifeosUtdView === "true") return "utd";
  const core = document.querySelector<HTMLElement>(".mobile-nav-wrap .primary-nav")?.dataset.activeView;
  if (core === "today" || core === "todo" || core === "week" || core === "inbox" || core === "settings") return core;
  return "today";
}

function primaryView(view: UnifiedView): PrimaryView {
  if (view === "today" || view === "todo" || view === "week") return view;
  return "more";
}

function activateView(view: UnifiedView): void {
  if (view === "notes") {
    window.dispatchEvent(new Event("lifeos:close-gym"));
    window.dispatchEvent(new Event("lifeos:open-notes"));
    return;
  }

  if (view === "gym") {
    window.dispatchEvent(new Event("lifeos:close-notes"));
    window.dispatchEvent(new Event("lifeos:open-gym"));
    return;
  }

  window.dispatchEvent(new Event("lifeos:close-notes"));
  window.dispatchEvent(new Event("lifeos:close-gym"));
  if (view === "utd") {
    document.querySelector<HTMLButtonElement>('[data-lifeos-utd-nav="true"]')?.click();
    return;
  }
  document.querySelector<HTMLButtonElement>(`.mobile-nav-wrap .nav-item[data-index="${CORE_INDEX[view]}"]`)?.click();
}

function shouldIgnoreSwipe(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true;
  return Boolean(target.closest(
    "button, a, input, select, textarea, [role='button'], [contenteditable='true'], .day-strip, .task-list > li, .inbox-list > li, .timeline-item, [data-work-session-id], [data-todo-view='true'] article",
  ));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function UnifiedMobileNavigation() {
  const chromeRef = useRef<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const glassRef = useRef<HTMLSpanElement | null>(null);
  const glassPointerId = useRef<number | null>(null);
  const glassStartX = useRef(0);
  const glassStartOffset = useRef(0);
  const glassCurrentOffset = useRef(0);
  const glassSlotWidth = useRef(0);
  const glassDidDrag = useRef(false);
  const suppressNextClick = useRef(false);
  const [utdEnabled, setUtdEnabled] = useState(false);
  const [activeView, setActiveView] = useState<UnifiedView>("today");
  const [moreOpen, setMoreOpen] = useState(false);
  const activePrimary = primaryView(activeView);
  const activeIndex = moreOpen ? 3 : Math.max(0, ITEMS.findIndex((item) => item.id === activePrimary));
  const navStyle = {
    "--tab-count": ITEMS.length,
    "--active-index": activeIndex,
  } as CSSProperties;
  const items = useMemo(() => ITEMS, []);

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
      attributeFilter: ["data-lifeos-utd-enabled", "data-lifeos-utd-view", "data-lifeos-gym-view", "data-lifeos-notes-view", "data-lifeos-todo-view"],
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
    const chrome = chromeRef.current;
    if (!chrome) return;

    const blockSelection = (event: Event) => event.preventDefault();
    const selectionTouchesChrome = (node: Node | null) => {
      if (!node) return false;
      const element = node instanceof Element ? node : node.parentElement;
      return Boolean(element && chrome.contains(element));
    };
    const clearChromeSelection = () => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return;
      if (selectionTouchesChrome(selection.anchorNode) || selectionTouchesChrome(selection.focusNode)) {
        selection.removeAllRanges();
      }
    };

    chrome.addEventListener("selectstart", blockSelection);
    document.addEventListener("selectionchange", clearChromeSelection);
    return () => {
      chrome.removeEventListener("selectstart", blockSelection);
      document.removeEventListener("selectionchange", clearChromeSelection);
    };
  }, []);

  useEffect(() => {
    if (!moreOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoreOpen(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [moreOpen]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const root = document.documentElement;
    if (root.dataset.lifeosStandalone !== "true") return;
    const media = window.matchMedia("(max-width: 720px)");

    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;
    let startedAt = 0;

    const clearSwipe = () => {
      pointerId = null;
    };

    const onMediaChange = () => {
      if (!media.matches) clearSwipe();
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!media.matches || moreOpen) return;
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
      if (!media.matches || pointerId !== event.pointerId) return;
      lastX = event.clientX;
      lastY = event.clientY;
    };

    const finish = (event: PointerEvent) => {
      if (pointerId !== event.pointerId) return;
      if (!media.matches) {
        clearSwipe();
        return;
      }
      const dx = lastX - startX;
      const dy = lastY - startY;
      const elapsed = Math.max(1, event.timeStamp - startedAt);
      clearSwipe();

      const horizontal = Math.abs(dx) > 68 && Math.abs(dx) > Math.abs(dy) * 1.35;
      const quickFlick = Math.abs(dx) > 42 && Math.abs(dx / elapsed) > 0.42 && Math.abs(dx) > Math.abs(dy) * 1.5;
      if (!horizontal && !quickFlick) return;

      const current = primaryView(readActiveView());
      const index = items.findIndex((item) => item.id === current);
      if (index < 0) return;
      const nextIndex = dx < 0 ? index + 1 : index - 1;
      const next = items[nextIndex]?.id;
      if (next === "today" || next === "todo" || next === "week") activateView(next);
      if (next === "more") setMoreOpen(true);
    };

    const cancel = (event: PointerEvent) => {
      if (pointerId === event.pointerId) clearSwipe();
    };

    media.addEventListener("change", onMediaChange);
    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    document.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerup", finish, { passive: true });
    document.addEventListener("pointercancel", cancel, { passive: true });
    return () => {
      media.removeEventListener("change", onMediaChange);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerup", finish);
      document.removeEventListener("pointercancel", cancel);
    };
  }, [items, moreOpen]);

  const clearGlassDragStyles = () => {
    const nav = navRef.current;
    if (!nav) return;
    delete nav.dataset.glassDragging;
    nav.style.removeProperty("--glass-drag-x");
    nav.style.removeProperty("--glass-drag-scale-x");
  };

  const handleGlassPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;

    const nav = navRef.current;
    const glass = glassRef.current;
    if (!nav || !glass) return;

    const glassRect = glass.getBoundingClientRect();
    const hitPadding = 6;
    const grabbedGlass =
      event.clientX >= glassRect.left - hitPadding &&
      event.clientX <= glassRect.right + hitPadding &&
      event.clientY >= glassRect.top - hitPadding &&
      event.clientY <= glassRect.bottom + hitPadding;
    if (!grabbedGlass) return;

    const slotWidth = Math.max(1, (nav.getBoundingClientRect().width - 10) / ITEMS.length);
    const startOffset = activeIndex * slotWidth;

    glassPointerId.current = event.pointerId;
    glassStartX.current = event.clientX;
    glassStartOffset.current = startOffset;
    glassCurrentOffset.current = startOffset;
    glassSlotWidth.current = slotWidth;
    glassDidDrag.current = false;
    suppressNextClick.current = false;

    nav.dataset.glassDragging = "true";
    nav.style.setProperty("--glass-drag-x", `${startOffset}px`);
    nav.style.setProperty("--glass-drag-scale-x", "1");
    nav.setPointerCapture(event.pointerId);
  };

  const handleGlassPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (glassPointerId.current !== event.pointerId) return;

    const nav = navRef.current;
    if (!nav) return;

    const dx = event.clientX - glassStartX.current;
    const slotWidth = glassSlotWidth.current;
    const maxOffset = slotWidth * (ITEMS.length - 1);
    const nextOffset = clamp(glassStartOffset.current + dx, 0, maxOffset);
    const stretch = 1 + Math.min(0.055, Math.abs(dx) / Math.max(slotWidth, 1) * 0.04);

    if (Math.abs(dx) > 5) glassDidDrag.current = true;
    glassCurrentOffset.current = nextOffset;
    nav.style.setProperty("--glass-drag-x", `${nextOffset}px`);
    nav.style.setProperty("--glass-drag-scale-x", stretch.toFixed(3));
  };

  const finishGlassDrag = (event: ReactPointerEvent<HTMLElement>, cancelled = false) => {
    if (glassPointerId.current !== event.pointerId) return;

    const nav = navRef.current;
    if (!nav) return;

    glassPointerId.current = null;
    if (nav.hasPointerCapture(event.pointerId)) nav.releasePointerCapture(event.pointerId);

    if (cancelled || !glassDidDrag.current) {
      nav.style.setProperty("--active-index", String(activeIndex));
      clearGlassDragStyles();
      return;
    }

    const slotWidth = glassSlotWidth.current;
    const nearestIndex = clamp(Math.round(glassCurrentOffset.current / Math.max(slotWidth, 1)), 0, ITEMS.length - 1);
    const next = ITEMS[nearestIndex]?.id;

    suppressNextClick.current = true;
    nav.style.setProperty("--active-index", String(nearestIndex));
    clearGlassDragStyles();

    if (next === "more") {
      setMoreOpen(true);
    } else if (next === "today" || next === "todo" || next === "week") {
      setMoreOpen(false);
      activateView(next);
    }

    window.setTimeout(() => {
      suppressNextClick.current = false;
    }, 250);
  };

  const openMoreDestination = (view: UnifiedView) => {
    setMoreOpen(false);
    activateView(view);
  };

  return (
    <div
      ref={chromeRef}
      className={styles.wrap}
      onContextMenu={(event) => event.preventDefault()}
      onDragStart={(event) => event.preventDefault()}
      onPointerDown={() => window.getSelection()?.removeAllRanges()}
    >
      {moreOpen && (
        <>
          <button className={styles.moreBackdrop} type="button" aria-label="Close More" onClick={() => setMoreOpen(false)} />
          <section className={styles.moreSheet} aria-label="More destinations">
            <header className={styles.moreHeader}>
              <div><strong>More</strong></div>
              <button type="button" aria-label="Close More" onClick={() => setMoreOpen(false)}><X aria-hidden="true" size={19} /></button>
            </header>
            <div className={styles.moreItems}>
              <button type="button" onClick={() => openMoreDestination("notes")}>
                <span className={styles.moreIcon}><NotebookPen aria-hidden="true" size={21} /></span>
                <span><strong>Notes</strong><small>Handwriting, voice, and transcripts</small></span>
              </button>
              <button type="button" onClick={() => openMoreDestination("gym")}>
                <span className={styles.moreIcon}><Dumbbell aria-hidden="true" size={21} /></span>
                <span><strong>Gym</strong><small>Workout, sets, PRs, and history</small></span>
              </button>
              <button type="button" onClick={() => openMoreDestination("inbox")}>
                <span className={styles.moreIcon}><Inbox aria-hidden="true" size={21} /></span>
                <span><strong>Inbox</strong><small>Tasks waiting for you</small></span>
              </button>
              {utdEnabled && (
                <button type="button" onClick={() => openMoreDestination("utd")}>
                  <span className={styles.moreIcon}><School aria-hidden="true" size={21} /></span>
                  <span><strong>UTD</strong><small>Campus, classes, dining, and more</small></span>
                </button>
              )}
              <button type="button" onClick={() => openMoreDestination("settings")}>
                <span className={styles.moreIcon}><Settings aria-hidden="true" size={21} /></span>
                <span><strong>Settings</strong><small>Routines, coordinator, and backups</small></span>
              </button>
            </div>
          </section>
        </>
      )}

      <nav
        ref={navRef}
        className={styles.nav}
        aria-label="Primary navigation"
        style={navStyle}
        onPointerDown={handleGlassPointerDown}
        onPointerMove={handleGlassPointerMove}
        onPointerUp={(event) => finishGlassDrag(event)}
        onPointerCancel={(event) => finishGlassDrag(event, true)}
      >
        <span ref={glassRef} className={styles.glass} aria-hidden="true" />
        {items.map((item) => {
          const Icon = item.icon;
          const active = item.id === "more" ? moreOpen || activePrimary === "more" : activePrimary === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={styles.item}
              data-active={active}
              aria-current={active ? "page" : undefined}
              onClick={() => {
                if (suppressNextClick.current) {
                  suppressNextClick.current = false;
                  return;
                }
                if (item.id === "more") setMoreOpen((current) => !current);
                else {
                  setMoreOpen(false);
                  activateView(item.id);
                }
              }}
            >
              <Icon aria-hidden="true" size={21} strokeWidth={active ? 2.1 : 1.8} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
