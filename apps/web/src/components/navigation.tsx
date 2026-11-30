"use client";

/**
 * Four direct destinations for the iPhone: Upcoming, To Do, Dining, More.
 * The dock commits taps on touch release so it feels immediate in Safari.
 */
import { CalendarDays, LayoutGrid, ListChecks, UtensilsCrossed } from "lucide-react";
import { useRef, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { preloadLifeOSView } from "@/lib/navigation/view-preload";
import { playHaptic } from "@/lib/haptics";
import { navigationSimpleStyles as styles } from "@/components/lifeos-style-classes";

export type AppView = "week" | "upcoming" | "todo" | "roommates" | "utd" | "more" | "settings";
export type UtdSection = "gym" | "hours" | "dining";

export const LIFEOS_CORE_NAVIGATE_EVENT = "lifeos:navigate-core";
export const LIFEOS_CORE_VIEW_CHANGED_EVENT = "lifeos:core-view-changed";

const ITEMS: Array<{ id: AppView; label: string; icon: typeof CalendarDays }> = [
  { id: "upcoming", label: "Upcoming", icon: CalendarDays },
  { id: "todo", label: "To Do", icon: ListChecks },
  { id: "utd", label: "Dining", icon: UtensilsCrossed },
  { id: "more", label: "More", icon: LayoutGrid },
];

interface NavigationProps {
  activeView: AppView;
  onChange(view: AppView): void;
  onUtdShortcut?(section: UtdSection): void;
}

function scrollWorkspaceToTop() {
  const behavior: ScrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  document.querySelector(".workspace")?.scrollTo({ top: 0, behavior });
  window.scrollTo({ top: 0, behavior });
}

export function Navigation({ activeView, onChange, onUtdShortcut }: NavigationProps) {
  const start = useRef<{ x: number; y: number; pointerId: number; view: AppView | null } | null>(null);
  const suppressClick = useRef(false);
  const earlyTouchButton = useRef<HTMLButtonElement | null>(null);

  function choose(view: AppView) {
    playHaptic("selection");
    // Like an iOS tab bar, tapping the tab you're already on returns to the top.
    const onDining = view === "utd" && activeView === "utd" && ["", "#dining"].includes(window.location.hash);
    if ((view === activeView && view !== "utd") || onDining) {
      scrollWorkspaceToTop();
      return;
    }
    if (view === "utd" && onUtdShortcut) onUtdShortcut("dining");
    else onChange(view);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLElement>) {
    earlyTouchButton.current = null;
    suppressClick.current = false;
    if (event.pointerType !== "touch" || !event.currentTarget.closest(".mobile-nav-wrap")) return;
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
    if (Math.abs(dx) <= 10 && Math.abs(dy) <= 10 && origin.view) {
      const button = (event.target as Element).closest<HTMLButtonElement>("button[data-view]");
      if (button?.dataset.view === origin.view) {
        earlyTouchButton.current = button;
        choose(origin.view);
      }
      return;
    }
    if (Math.abs(dx) < 48 || Math.abs(dy) > 30 || Math.abs(dy) > Math.abs(dx) * .55) return;
    const current = activeView === "week" ? "upcoming"
      : activeView === "settings" || activeView === "roommates" ? "more" : activeView;
    const index = ITEMS.findIndex(item => item.id === current);
    const next = ITEMS[index + (dx < 0 ? 1 : -1)];
    if (!next) return;
    suppressClick.current = true;
    choose(next.id);
    window.setTimeout(() => { suppressClick.current = false; }, 350);
  }

  function onClickCapture(event: ReactMouseEvent<HTMLElement>) {
    const earlyButton = earlyTouchButton.current;
    earlyTouchButton.current = null;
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
    if (index < 0) return;
    let next: number;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown": next = (index + 1) % buttons.length; break;
      case "ArrowLeft":
      case "ArrowUp": next = (index - 1 + buttons.length) % buttons.length; break;
      case "Home": next = 0; break;
      case "End": next = buttons.length - 1; break;
      default: return;
    }
    event.preventDefault();
    buttons[next].focus();
  }

  return (
    <nav className={styles.nav + " primary-nav"} data-lifeos-haptic="manual"
      aria-label="Primary navigation" data-active-view={activeView}
      data-destination-count={ITEMS.length} data-swipe-navigation="true"
      onPointerDown={onPointerDown} onPointerUp={onPointerUp}
      onPointerCancel={() => { start.current = null; }}
      onClickCapture={onClickCapture} onKeyDown={onKeyDown}>
      {ITEMS.map((item, index) => {
        const Icon = item.icon;
        const active = item.id === activeView
          || (item.id === "upcoming" && activeView === "week")
          || (item.id === "more" && (activeView === "settings" || activeView === "roommates"));
        return (
          <button key={item.id} type="button" className={styles.item + " nav-item"}
            data-index={index} data-view={item.id} data-active={active}
            aria-current={active ? "page" : undefined}
            aria-label={item.label}
            onPointerEnter={() => preloadLifeOSView(item.id)}
            onFocus={() => preloadLifeOSView(item.id)}
            onTouchStart={() => preloadLifeOSView(item.id)}
            onClick={() => choose(item.id)}>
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
