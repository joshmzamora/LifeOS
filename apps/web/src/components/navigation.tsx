"use client";

/**
 * The one navigation, used twice: the phone dock and the desktop sidebar.
 * Every profile gets the same four tabs plus the profile button, which opens
 * Profiles (switch profile, More screens, UTD links, appearance).
 * The dock commits taps on touch release so it feels immediate in Safari.
 */
import { CalendarDays, Dumbbell, ListChecks, UtensilsCrossed } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { preloadLifeOSView } from "@/lib/navigation/view-preload";
import { playHaptic } from "@/lib/haptics";
import { navigationSimpleStyles as styles } from "@/components/lifeos-style-classes";

/** Tabs: upcoming, utd (gym/dining) and roommates. More screens: todo, settings, utd#hours. */
export type AppView = "upcoming" | "roommates" | "utd" | "todo" | "settings";
export type UtdSection = "gym" | "hours" | "dining";
/** Which accent and dock tab a screen belongs to. More screens share the profile button. */
export type TabId = "calendar" | "gym" | "chores" | "dining" | "more";

export const LIFEOS_CORE_NAVIGATE_EVENT = "lifeos:navigate-core";
export const LIFEOS_CORE_VIEW_CHANGED_EVENT = "lifeos:core-view-changed";

interface NavItem {
  tab: Exclude<TabId, "more">;
  view: AppView;
  label: string;
  icon: typeof CalendarDays;
  section?: UtdSection;
}

export const TABS: NavItem[] = [
  { tab: "calendar", view: "upcoming", label: "Calendar", icon: CalendarDays },
  { tab: "gym", view: "utd", label: "Gym", icon: Dumbbell, section: "gym" },
  { tab: "chores", view: "roommates", label: "Chores", icon: ListChecks },
  { tab: "dining", view: "utd", label: "Dining", icon: UtensilsCrossed, section: "dining" },
];

export function tabFor(view: AppView, section: UtdSection): TabId {
  if (view === "upcoming") return "calendar";
  if (view === "roommates") return "chores";
  if (view === "utd" && section !== "hours") return section;
  return "more";
}

function currentUtdSection(): UtdSection {
  const hash = typeof window === "undefined" ? "" : window.location.hash.slice(1);
  return hash === "gym" || hash === "hours" ? hash : "dining";
}

interface NavigationProps {
  activeView: AppView;
  onChange(view: AppView): void;
  onUtdShortcut(section: UtdSection): void;
  profileName: string;
}

function scrollActiveToTop() {
  const behavior: ScrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  // Gym and Dining scroll inside the UTD hub; the other tabs scroll the workspace.
  document.querySelectorAll(".workspace, .utd-hub_content").forEach((element) => element.scrollTo({ top: 0, behavior }));
}

export function Navigation({ activeView, onChange, onUtdShortcut, profileName }: NavigationProps) {
  const start = useRef<{ x: number; y: number; pointerId: number; index: number } | null>(null);
  const suppressClick = useRef(false);
  const earlyTouchButton = useRef<HTMLButtonElement | null>(null);
  const [section, setSection] = useState<UtdSection>("dining");
  const active = tabFor(activeView, section);

  useEffect(() => {
    const sync = () => setSection(currentUtdSection());
    sync();
    window.addEventListener("hashchange", sync);
    window.addEventListener("lifeos:utd-route", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("lifeos:utd-route", sync);
    };
  }, []);

  // lifeos.css picks the accent from this one attribute (see "Accent" there).
  useLayoutEffect(() => {
    document.documentElement.dataset.lifeosTab = active;
  }, [active]);

  function choose(item: NavItem) {
    playHaptic("selection");
    // Like an iOS tab bar, tapping the tab you're already on returns to the top.
    if (item.tab === active) {
      scrollActiveToTop();
      return;
    }
    if (item.section) {
      setSection(item.section);
      onUtdShortcut(item.section);
    } else onChange(item.view);
  }

  function openProfiles() {
    playHaptic("selection");
    window.dispatchEvent(new Event("lifeos:open-profiles"));
  }

  function onPointerDown(event: ReactPointerEvent<HTMLElement>) {
    earlyTouchButton.current = null;
    suppressClick.current = false;
    if (event.pointerType !== "touch" || !event.currentTarget.closest(".mobile-nav-wrap")) return;
    const button = (event.target as Element).closest<HTMLButtonElement>("button[data-index]");
    start.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId, index: Number(button?.dataset.index ?? -1) };
  }

  function onPointerUp(event: ReactPointerEvent<HTMLElement>) {
    const origin = start.current;
    start.current = null;
    if (!origin || origin.pointerId !== event.pointerId) return;
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    if (Math.abs(dx) <= 10 && Math.abs(dy) <= 10) {
      const button = (event.target as Element).closest<HTMLButtonElement>("button[data-index]");
      const item = TABS[Number(button?.dataset.index)];
      if (item && Number(button?.dataset.index) === origin.index) {
        earlyTouchButton.current = button;
        choose(item);
      }
      return;
    }
    // Horizontal swipes along the dock move one tab.
    if (Math.abs(dx) < 48 || Math.abs(dy) > 30 || Math.abs(dy) > Math.abs(dx) * .55) return;
    const from = origin.index >= 0 ? origin.index : TABS.findIndex((item) => item.tab === active);
    const next = TABS[from + (dx < 0 ? 1 : -1)];
    if (!next) return;
    suppressClick.current = true;
    choose(next);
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
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
    const index = buttons.findIndex((button) => button === (event.target as HTMLElement).closest("button"));
    if (index < 0) return;
    const next = { ArrowRight: index + 1, ArrowDown: index + 1, ArrowLeft: index - 1, ArrowUp: index - 1, Home: 0, End: buttons.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    buttons[(next + buttons.length) % buttons.length].focus();
  }

  return (
    <nav className={styles.nav + " primary-nav"} data-lifeos-haptic="manual"
      aria-label="Primary navigation" data-active-view={activeView} data-active-tab={active}
      data-swipe-navigation="true"
      onPointerDown={onPointerDown} onPointerUp={onPointerUp}
      onPointerCancel={() => { start.current = null; }}
      onClickCapture={onClickCapture} onKeyDown={onKeyDown}>
      {TABS.map((item, index) => {
        const Icon = item.icon;
        const selected = item.tab === active;
        return (
          <button key={item.tab} type="button" className={styles.item + " nav-item"}
            data-index={index} data-view={item.view} data-section={item.section ?? ""}
            data-active={selected} aria-current={selected ? "page" : undefined} aria-label={item.label}
            onPointerEnter={() => preloadLifeOSView(item.view, item.section)}
            onFocus={() => preloadLifeOSView(item.view, item.section)}
            onTouchStart={() => preloadLifeOSView(item.view, item.section)}
            onClick={() => choose(item)}>
            <span className={styles.glyph} aria-hidden="true">
              <Icon size={19} strokeWidth={selected ? 2.25 : 1.9} />
            </span>
            <span className={styles.label}>{item.label}</span>
          </button>
        );
      })}
      <button type="button" className={styles.item + " nav-item lifeos-profile-avatar-item"} data-active={active === "more"}
        aria-label={`Profile and more, current profile ${profileName}`} onClick={openProfiles}>
        <span className="lifeos-profile-avatar-dot" aria-hidden="true">{profileName.charAt(0)}</span>
        <span className={styles.label}>{profileName}</span>
      </button>
    </nav>
  );
}
