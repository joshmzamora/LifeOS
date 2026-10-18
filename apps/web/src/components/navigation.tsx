"use client";

/**
 * Canonical top-level nav IDs and button gestures; URL and history are owned elsewhere.
 * Read root AGENTS.md and the nearest scoped AGENTS.md before changing this module.
 */

import { ListChecks, CalendarDays, ChevronUp, Clock3, Dumbbell, LayoutGrid, School, UtensilsCrossed } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { preloadLifeOSView } from "@/lib/navigation/view-preload";
import { playHaptic } from "@/lib/haptics";
import { navigationSimpleStyles as styles } from "@/components/lifeos-style-classes";

export type AppView =
  | "week"
  | "upcoming"
  | "todo"
  | "roommates"
  | "utd"
  | "more"
  | "settings";

export type UtdSection = "gym" | "hours" | "dining";

export const LIFEOS_CORE_NAVIGATE_EVENT = "lifeos:navigate-core";
export const LIFEOS_CORE_VIEW_CHANGED_EVENT = "lifeos:core-view-changed";

const ITEMS: Array<{ id: AppView; label: string; icon: typeof CalendarDays }> = [
  { id: "week", label: "Calendar", icon: CalendarDays },
  { id: "todo", label: "To Do", icon: ListChecks },
  { id: "utd", label: "UTD", icon: School },
  { id: "more", label: "More", icon: LayoutGrid },
];

const SECONDARY_VIEWS: AppView[] = ["settings"];
interface NavigationProps {
  activeView: AppView;
  onChange(view: AppView): void;
  onUtdShortcut?(section: UtdSection): void;
}
export function Navigation({ activeView, onChange, onUtdShortcut }: NavigationProps) {
  const items = ITEMS;
  const start = useRef<{ x: number; y: number; pointerId: number; view: AppView | null } | null>(null);
  const suppressClick = useRef(false);
  const earlyTouchButton = useRef<HTMLButtonElement | null>(null);
  const [utdMenuAnchor, setUtdMenuAnchor] = useState<{ left: number; top: number } | null>(null);
  const menuId = useId();
  const utdPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const utdPressOrigin = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const longPressOpened = useRef(false);
  const lastUtdTapAt = useRef(0);
  const focusUtdShortcutOnOpen = useRef(false);
  const utdShortcutTrigger = useRef<HTMLButtonElement | null>(null);

  function clearUtdPress() {
    if (utdPressTimer.current !== null) clearTimeout(utdPressTimer.current);
    utdPressTimer.current = null;
    utdPressOrigin.current = null;
  }

  function openUtdShortcuts(button: HTMLButtonElement, keyboard = false) {
    focusUtdShortcutOnOpen.current = keyboard;
    utdShortcutTrigger.current = button;
    preloadLifeOSView("utd");
    playHaptic("confirm");
    const rect = button.getBoundingClientRect();
    const width = Math.min(300, window.innerWidth - 24);
    setUtdMenuAnchor({
      left: Math.max(width / 2 + 12, Math.min(window.innerWidth - width / 2 - 12, rect.left + rect.width / 2)),
      top: Math.max(82, rect.top - 10),
    });
  }

  useEffect(() => {
    if (!utdMenuAnchor) return;
    if (focusUtdShortcutOnOpen.current) {
      focusUtdShortcutOnOpen.current = false;
      document.getElementById(menuId)?.querySelector<HTMLButtonElement>("button")?.focus();
    }
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Element && (event.target.closest(".lifeos-utd-shortcuts") || event.target.closest('button[data-view="utd"]'))) return;
      setUtdMenuAnchor(null);
    };
    const dismissKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const focusWasInMenu = document.activeElement?.closest?.(".lifeos-utd-shortcuts");
      setUtdMenuAnchor(null);
      if (focusWasInMenu) utdShortcutTrigger.current?.focus();
    };
    document.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", dismissKey);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("keydown", dismissKey);
    };
  }, [menuId, utdMenuAnchor]);

  function changeView(view: AppView) {
    setUtdMenuAnchor(null);
    onChange(view);
  }

  function chooseUtdShortcut(section: UtdSection) {
    setUtdMenuAnchor(null);
    playHaptic("selection");
    if (onUtdShortcut) onUtdShortcut(section);
    else onChange("utd");
  }

  // The dock supports short horizontal swipes without intercepting vertical page scrolling.
  function onPointerDown(event: ReactPointerEvent<HTMLElement>) {
    clearUtdPress();
    earlyTouchButton.current = null;
    suppressClick.current = false;
    longPressOpened.current = false;
    const button = (event.target as Element).closest<HTMLButtonElement>("button[data-view]");
    if (button?.dataset.view === "utd" && event.button === 0) {
      utdPressOrigin.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
      utdPressTimer.current = setTimeout(() => {
        longPressOpened.current = true;
        openUtdShortcuts(button);
        clearUtdPress();
      }, 450);
    }
    if (event.pointerType !== "touch" || !event.currentTarget.closest(".mobile-nav-wrap")) return;
    const view = ITEMS.find(item => item.id === button?.dataset.view)?.id ?? null;
    start.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId, view };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLElement>) {
    const press = utdPressOrigin.current;
    if (press && press.pointerId === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 12) {
      clearUtdPress();
    }
  }

  function onPointerCancel() {
    clearUtdPress();
    start.current = null;
    longPressOpened.current = false;
  }

  function onPointerUp(event: ReactPointerEvent<HTMLElement>) {
    clearUtdPress();
    const origin = start.current;
    start.current = null;
    if (longPressOpened.current) {
      longPressOpened.current = false;
      earlyTouchButton.current = (event.target as Element).closest<HTMLButtonElement>('button[data-view="utd"]');
      suppressClick.current = true;
      return;
    }
    if (!origin || origin.pointerId !== event.pointerId) return;
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    // Touch release precedes Safari's synthesized click, so commit a stationary
    // tab tap here. Retain onClick for mouse, keyboard, and accessibility.
    if (Math.abs(dx) <= 10 && Math.abs(dy) <= 10 && origin.view) {
      const button = (event.target as Element).closest<HTMLButtonElement>("button[data-view]");
      if (button?.dataset.view === origin.view) {
        earlyTouchButton.current = button;
        if (origin.view === "utd") {
          const now = event.timeStamp;
          if (lastUtdTapAt.current > 0 && now >= lastUtdTapAt.current && now - lastUtdTapAt.current < 350) {
            lastUtdTapAt.current = 0;
            openUtdShortcuts(button);
            return;
          }
          lastUtdTapAt.current = now;
        } else {
          lastUtdTapAt.current = 0;
        }
        playHaptic("selection");
        changeView(origin.view);
      }
      return;
    }
    if (Math.abs(dx) < 48 || Math.abs(dy) > 30 || Math.abs(dy) > Math.abs(dx) * .55) return;
    const current = activeView === "upcoming" ? "week" : activeView === "settings" || activeView === "roommates" ? "more" : activeView;
    const index = items.findIndex(item => item.id === current);
    const next = items[index + (dx < 0 ? 1 : -1)];
    if (!next) return;
    suppressClick.current = true;
    playHaptic("selection");
    changeView(next.id);
    // A swipe can synthesize a click on the originally touched tab in iOS Safari.
    window.setTimeout(() => { suppressClick.current = false; }, 350);
  }

  function onClickCapture(event: ReactMouseEvent<HTMLElement>) {
    // Portaled shortcuts bubble through this React nav; never swallow their click.
    if (event.target instanceof Element && event.target.closest(".lifeos-utd-shortcuts")) return;
    const earlyButton = earlyTouchButton.current;
    earlyTouchButton.current = null;
    // Ignore only the synthetic pointer click we already handled on touch release.
    // Keyboard and assistive clicks (detail=0) still work normally.
    if ((earlyButton && event.detail !== 0 && earlyButton.contains(event.target as Node)) || suppressClick.current) {
      event.preventDefault();
      event.stopPropagation();
      suppressClick.current = false;
    }
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-view]"));
    const target = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-view]");
    const index = buttons.findIndex(button => button === target);
    if (index < 0 || !target) return;
    if (target.dataset.view === "utd" && (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))) {
      event.preventDefault();
      openUtdShortcuts(target, true);
      return;
    }
    let next: number;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        next = (index + 1) % buttons.length;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        next = (index - 1 + buttons.length) % buttons.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = buttons.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    buttons[next].focus();
  }

  return (
    <nav className={`${styles.nav} primary-nav`} data-lifeos-haptic="manual" aria-label="Primary navigation" data-active-view={activeView} data-destination-count={items.length} data-swipe-navigation="true"
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
      onClickCapture={onClickCapture} onKeyDown={onKeyDown}>
      {items.map((item, index) => {
        const Icon = item.icon;
        const active = item.id === activeView
          || (item.id === "week" && activeView === "upcoming")
          || (item.id === "more" && (SECONDARY_VIEWS.includes(activeView) || activeView === "roommates"));
        return (
          <button
            key={item.id}
            type="button"
            className={`${styles.item} nav-item`}
            data-index={index}
            data-view={item.id}
            data-active={active}
            aria-current={active ? "page" : undefined}
            aria-expanded={item.id === "utd" ? utdMenuAnchor !== null : undefined}
            aria-controls={item.id === "utd" && utdMenuAnchor ? menuId : undefined}
            aria-label={item.id === "utd" ? "UTD. Long press, double tap, or open the context menu for Gym, Hours, and Dining shortcuts." : item.label}
            title={item.id === "utd" ? "UTD shortcuts: Gym, Hours, Dining" : undefined}
            onContextMenu={item.id === "utd" ? event => {
              event.preventDefault();
              clearUtdPress();
              longPressOpened.current = true;
              suppressClick.current = true;
              openUtdShortcuts(event.currentTarget);
            } : undefined}
            onDoubleClick={item.id === "utd" ? event => openUtdShortcuts(event.currentTarget) : undefined}
            onPointerEnter={() => preloadLifeOSView(item.id)}
            onFocus={() => preloadLifeOSView(item.id)}
            onTouchStart={() => preloadLifeOSView(item.id)}
            onClick={() => changeView(item.id)}
          >
            <span className={styles.selection} aria-hidden="true" />
            <span className={styles.glyph} aria-hidden="true">
              <Icon size={19} strokeWidth={active ? 2.25 : 1.9} />
            </span>
            <span className={styles.label}>{item.label}{item.id === "utd" && <span className="nav-utd-shortcut-hint" aria-hidden="true"><ChevronUp size={9} /></span>}</span>
          </button>
        );
      })}
      {utdMenuAnchor && typeof document !== "undefined" && createPortal(
        <div
          id={menuId}
          className="lifeos-utd-shortcuts"
          data-lifeos-haptic="manual"
          role="group"
          aria-label="UTD quick sections"
          style={{ left: utdMenuAnchor.left, top: utdMenuAnchor.top }}
          onKeyDown={event => {
            if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
            const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
            const index = buttons.indexOf(event.target as HTMLButtonElement);
            if (index < 0) return;
            event.preventDefault();
            buttons[(index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length].focus();
          }}
        >
          {([
            { id: "gym", label: "Gym", icon: Dumbbell },
            { id: "hours", label: "Hours", icon: Clock3 },
            { id: "dining", label: "Dining", icon: UtensilsCrossed },
          ] as const).map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => chooseUtdShortcut(id)}>
              <Icon size={19} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>,
        document.body,
      )}
    </nav>
  );
}
