"use client";

/**
 * Canonical top-level nav IDs and button gestures; URL and history are owned elsewhere.
 * Read root AGENTS.md and the nearest scoped AGENTS.md before changing this module.
 */

import { ListChecks, CalendarDays, LayoutGrid, School } from "lucide-react";
import { useRef, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { preloadLifeOSView } from "@/lib/navigation/view-preload";
import { navigationSimpleStyles as styles } from "@/components/lifeos-style-classes";

export type AppView =
  | "week"
  | "upcoming"
  | "todo"
  | "roommates"
  | "utd"
  | "more"
  | "settings";

export const LIFEOS_CORE_NAVIGATE_EVENT = "lifeos:navigate-core";
export const LIFEOS_CORE_VIEW_CHANGED_EVENT = "lifeos:core-view-changed";

const ITEMS: Array<{ id: AppView; label: string; icon: typeof CalendarDays }> = [
  { id: "week", label: "Calendar", icon: CalendarDays },
  { id: "todo", label: "To Do", icon: ListChecks },
  { id: "utd", label: "UTD", icon: School },
  { id: "more", label: "More", icon: LayoutGrid },
];

const SECONDARY_VIEWS: AppView[] = ["settings"];
interface NavigationProps { activeView: AppView; onChange(view: AppView): void; }
export function Navigation({ activeView, onChange }: NavigationProps) {
  const items = ITEMS;
  const start = useRef<{ x: number; y: number; pointerId: number; view: AppView | null } | null>(null);
  const suppressClick = useRef(false);
  const earlyTouchButton = useRef<HTMLButtonElement | null>(null);

  // The dock supports short horizontal swipes without intercepting vertical page scrolling.
  function onPointerDown(event: ReactPointerEvent<HTMLElement>) {
    earlyTouchButton.current = null;
    if (event.pointerType !== "touch" || !event.currentTarget.closest(".mobile-nav-wrap")) return;
    suppressClick.current = false;
    const button = (event.target as Element).closest<HTMLButtonElement>("button[data-view]");
    const view = ITEMS.find(item => item.id === button?.dataset.view)?.id ?? null;
    start.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId, view };
  }

  function onPointerUp(event: ReactPointerEvent<HTMLElement>) {
    const origin = start.current;
    start.current = null;
    if (!origin || origin.pointerId !== event.pointerId) return;
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    // Touch release precedes Safari's synthesized click, so commit a stationary
    // tab tap here. Retain onClick for mouse, keyboard, and accessibility.
    if (Math.abs(dx) <= 10 && Math.abs(dy) <= 10 && origin.view) {
      const button = (event.target as Element).closest<HTMLButtonElement>("button[data-view]");
      if (button?.dataset.view === origin.view) {
        earlyTouchButton.current = button;
        onChange(origin.view);
      }
      return;
    }
    if (Math.abs(dx) < 48 || Math.abs(dy) > 30 || Math.abs(dy) > Math.abs(dx) * .55) return;
    const current = activeView === "upcoming" ? "week" : activeView === "settings" || activeView === "roommates" ? "more" : activeView;
    const index = items.findIndex(item => item.id === current);
    const next = items[index + (dx < 0 ? 1 : -1)];
    if (!next) return;
    suppressClick.current = true;
    onChange(next.id);
    // A swipe can synthesize a click on the originally touched tab in iOS Safari.
    window.setTimeout(() => { suppressClick.current = false; }, 350);
  }

  function onClickCapture(event: ReactMouseEvent<HTMLElement>) {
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
    const target = (event.target as HTMLElement).closest("button[data-view]");
    const index = buttons.findIndex(button => button === target);
    if (index < 0) return;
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
    <nav className={`${styles.nav} primary-nav`} aria-label="Primary navigation" data-active-view={activeView} data-destination-count={items.length} data-swipe-navigation="true"
      onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={() => { start.current = null; }}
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
            onPointerEnter={() => preloadLifeOSView(item.id)}
            onFocus={() => preloadLifeOSView(item.id)}
            onTouchStart={() => preloadLifeOSView(item.id)}
            onClick={() => onChange(item.id)}
          >
            <span className={styles.selection} aria-hidden="true" />
            <span className={styles.glyph} aria-hidden="true">
              <Icon size={19} strokeWidth={active ? 2.25 : 1.9} />
            </span>
            <span className={styles.label}>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
