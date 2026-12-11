"use client";

/**
 * One navigation for the phone dock and the desktop sidebar. Every profile gets
 * Calendar, Gym, Chores, Dining and the profile button in the same order.
 * The dock commits taps on touch release so it feels immediate in Safari.
 */
import { CalendarDays, Dumbbell, LayoutGrid, ListChecks, UtensilsCrossed } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { preloadLifeOSView } from "@/lib/navigation/view-preload";
import { playHaptic } from "@/lib/haptics";
import { navigationSimpleStyles as styles } from "@/components/lifeos-style-classes";

export type AppView = "week" | "upcoming" | "todo" | "roommates" | "utd" | "more" | "settings";
export type UtdSection = "gym" | "hours" | "dining";

export const LIFEOS_CORE_NAVIGATE_EVENT = "lifeos:navigate-core";
export const LIFEOS_CORE_VIEW_CHANGED_EVENT = "lifeos:core-view-changed";

interface NavItem {
  id: AppView;
  label: string;
  icon: typeof CalendarDays;
  utdSection?: UtdSection;
}

const ITEMS: NavItem[] = [
  { id: "upcoming", label: "Upcoming", icon: CalendarDays },
  { id: "todo", label: "To Do", icon: ListChecks },
  { id: "utd", label: "Dining", icon: UtensilsCrossed },
  { id: "more", label: "More", icon: LayoutGrid },
];

/** Shared suite shell: Calendar (Upcoming only), Gym, Chores, Dining. */
const BASIC_ITEMS: NavItem[] = [
  { id: "upcoming", label: "Calendar", icon: CalendarDays },
  { id: "utd", label: "Gym", icon: Dumbbell, utdSection: "gym" },
  { id: "roommates", label: "Chores", icon: ListChecks },
  { id: "utd", label: "Dining", icon: UtensilsCrossed, utdSection: "dining" },
];

interface NavigationProps {
  activeView: AppView;
  onChange(view: AppView): void;
  onUtdShortcut?(section: UtdSection): void;
  /** Shared suite dock variant; see lib/personalization/profile-access.ts. */
  basic?: boolean;
  /** Name shown on the profile switcher (basic only). */
  profileName?: string | null;
  onOpenProfiles?(): void;
}

function scrollWorkspaceToTop() {
  const behavior: ScrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  // Gym and Dining scroll inside the UTD hub; the other tabs scroll the workspace.
  document.querySelectorAll(".workspace, .utd-hub_content").forEach((element) => element.scrollTo({ top: 0, behavior }));
  window.scrollTo({ top: 0, behavior });
}

export function Navigation({ activeView, onChange, onUtdShortcut, basic = false, profileName = null, onOpenProfiles }: NavigationProps) {
  const items = basic ? BASIC_ITEMS : ITEMS;
  const start = useRef<{ x: number; y: number; pointerId: number; view: AppView | null } | null>(null);
  const suppressClick = useRef(false);
  const earlyTouchButton = useRef<HTMLButtonElement | null>(null);
  const [utdSection, setUtdSection] = useState<UtdSection>("dining");

  useEffect(() => {
    if (!basic) return;
    const syncSection = () => {
      const hash = window.location.hash.slice(1);
      setUtdSection(hash === "gym" ? "gym" : "dining");
    };
    syncSection();
    window.addEventListener("hashchange", syncSection);
    window.addEventListener("lifeos:utd-route", syncSection);
    return () => {
      window.removeEventListener("hashchange", syncSection);
      window.removeEventListener("lifeos:utd-route", syncSection);
    };
  }, [basic]);

  // lifeos.css picks the accent from this one attribute (see "Accent" there).
  useLayoutEffect(() => {
    if (!basic) return;
    document.documentElement.dataset.lifeosTab = activeView === "utd" ? utdSection
      : activeView === "roommates" ? "chores" : "calendar";
  }, [activeView, basic, utdSection]);

  function choose(view: AppView, section?: UtdSection) {
    playHaptic("selection");
    // Like an iOS tab bar, tapping the tab you're already on returns to the top.
    const onSameSection = view === "utd" && activeView === "utd" && section === utdSection;
    const onDining = view === "utd" && activeView === "utd" && section === undefined && ["", "#dining"].includes(window.location.hash);
    if ((view === activeView && view !== "utd") || onSameSection || onDining) {
      scrollWorkspaceToTop();
      return;
    }
    if (basic && section) setUtdSection(section);
    if (view === "utd" && onUtdShortcut) onUtdShortcut(section ?? "dining");
    else onChange(view);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLElement>) {
    earlyTouchButton.current = null;
    suppressClick.current = false;
    if (event.pointerType !== "touch" || !event.currentTarget.closest(".mobile-nav-wrap")) return;
    const button = (event.target as Element).closest<HTMLButtonElement>("button[data-view]");
    const view = items.find(item => item.id === button?.dataset.view)?.id ?? null;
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
      const section = button?.dataset.section === "gym" || button?.dataset.section === "dining"
        ? button.dataset.section : undefined;
      if (button?.dataset.view === origin.view) {
        earlyTouchButton.current = button;
        choose(origin.view, section);
      }
      return;
    }
    if (Math.abs(dx) < 48 || Math.abs(dy) > 30 || Math.abs(dy) > Math.abs(dx) * .55) return;
    const originButton = (event.target as Element).closest<HTMLButtonElement>("button[data-view]");
    const originIndex = Number(originButton?.dataset.index ?? NaN);
    const current = activeView === "week" ? "upcoming"
      : activeView === "settings" || (!basic && activeView === "roommates") ? "more" : activeView;
    const index = Number.isSafeInteger(originIndex) && originIndex >= 0 && originIndex < items.length
      ? originIndex : items.findIndex(item => item.id === current && (!basic || item.utdSection === undefined || item.utdSection === utdSection));
    const next = items[index + (dx < 0 ? 1 : -1)];
    if (!next) return;
    suppressClick.current = true;
    choose(next.id, next.utdSection);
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
      data-basic-nav={basic || undefined}
      data-swipe-navigation="true"
      onPointerDown={onPointerDown} onPointerUp={onPointerUp}
      onPointerCancel={() => { start.current = null; }}
      onClickCapture={onClickCapture} onKeyDown={onKeyDown}>
      {items.map((item, index) => {
        const Icon = item.icon;
        const active = basic
          ? (item.utdSection ? activeView === "utd" && item.utdSection === utdSection : item.id === activeView)
          : item.id === activeView
            || (item.id === "upcoming" && activeView === "week")
            || (item.id === "more" && (activeView === "settings" || activeView === "roommates"));
        const key = basic && item.utdSection ? `${item.id}-${item.utdSection}` : item.id;
        return (
          <button key={key} type="button" className={styles.item + " nav-item"}
            data-index={index} data-view={item.id} data-section={item.utdSection ?? ""}
            data-active={active}
            aria-current={active ? "page" : undefined}
            aria-label={item.label}
            onPointerEnter={() => preloadLifeOSView(item.id)}
            onFocus={() => preloadLifeOSView(item.id)}
            onTouchStart={() => preloadLifeOSView(item.id)}
            onClick={() => choose(item.id, item.utdSection)}>
            <span className={styles.selection} aria-hidden="true" />
            <span className={styles.glyph} aria-hidden="true">
              <Icon size={19} strokeWidth={active ? 2.25 : 1.9} />
            </span>
            <span className={styles.label}>{item.label}</span>
          </button>
        );
      })}
      {basic && profileName && (
        <button type="button" className={styles.item + " nav-item lifeos-profile-avatar-item"}
          aria-label={`Switch profile, current profile ${profileName}`} title="Switch profile"
          onClick={() => onOpenProfiles?.()}>
          <span className="lifeos-profile-avatar-dot" aria-hidden="true">{profileName.charAt(0)}</span>
          <span className={styles.label}>{profileName}</span>
        </button>
      )}
    </nav>
  );
}
