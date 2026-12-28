"use client";

/**
 * The one navigation, used twice: the phone dock and the desktop sidebar.
 * Tabs come from preferences, so each profile picks and orders its own. The
 * profile button opens Profiles, so no screen can be lost: last in the sidebar,
 * and at the top right of every screen on a phone (ProfileCorner).
 * Press and hold a tab (or right-click it) to move, remove or add tabs.
 * The dock commits taps on touch release so it feels immediate in Safari.
 */
import { ArrowLeftRight, Clock3, Dumbbell, Fish, House, ListChecks, Minus, NotebookPen, Plus, Settings, Ticket, UtensilsCrossed } from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { DEFAULT_PREFERENCES, MAX_TABS, TAB_KEYS, type TabKey } from "@/lib/preferences/preferences";
import { preloadLifeOSView, prepareOnPress } from "@/lib/navigation/view-preload";
import { createDockLens, type DockLens } from "@/lib/pwa/dock-lens";
import { motionToken, prefersStill } from "@/lib/pwa/motion-tokens";
import { HOLD_MS } from "@/components/hold-menu";
import { playHaptic } from "@/lib/haptics";
import { navigationSimpleStyles as styles } from "@/components/lifeos-style-classes";

/** Tabs: home, upcoming, utd (gym/dining) and roommates. More screens: todo, settings, utd#hours. `stats` is a page of Settings. */
export type AppView = "home" | "upcoming" | "roommates" | "utd" | "tide" | "todo" | "settings" | "stats";
export type UtdSection = "gym" | "hours" | "dining";
/** Which accent and dock tab a screen belongs to. More screens share the profile button. */
export type TabId = "home" | "calendar" | "gym" | "chores" | "dining" | "tide" | "more";

export const LIFEOS_CORE_VIEW_CHANGED_EVENT = "lifeos:core-view-changed";

export const EDIT_TABS_EVENT = "lifeos:edit-tabs";
export const OPEN_COMMANDS_EVENT = "lifeos:open-commands";

interface Destination {
  label: string;
  /** The screen's own heading, where that says more than the tab has room for. */
  title?: string;
  icon: typeof Ticket;
  view: AppView;
  section?: UtdSection;
}

export const DESTINATIONS: Record<TabKey, Destination> = {
  home: { view: "home", label: "Home", icon: House },
  calendar: { view: "upcoming", label: "Events", icon: Ticket },
  gym: { view: "utd", label: "Gym", icon: Dumbbell, section: "gym" },
  chores: { view: "roommates", label: "Chores", icon: ListChecks },
  dining: { view: "utd", label: "Dining", icon: UtensilsCrossed, section: "dining" },
  tide: { view: "tide", label: "Tide", icon: Fish },
  hours: { view: "utd", label: "Hours", title: "Campus hours", icon: Clock3, section: "hours" },
  todo: { view: "todo", label: "To Do", icon: NotebookPen },
  settings: { view: "settings", label: "Settings", icon: Settings },
};

/** The tab a screen would be, whether or not it is in the bar. */
export function tabKeyFor(view: AppView, section: UtdSection): TabKey {
  if (view === "upcoming") return "calendar";
  if (view === "roommates") return "chores";
  if (view === "stats") return "settings";
  return view === "utd" ? section : view;
}

/** A computer has room for every screen: Home first, the chosen tabs in order, then the rest. */
export function sidebarOrder(tabs: TabKey[]): { main: TabKey[]; rest: TabKey[] } {
  const main: TabKey[] = tabs.includes("home") ? tabs : ["home", ...tabs];
  return { main, rest: TAB_KEYS.filter((tab) => !main.includes(tab)) };
}

export function pressForDestination(tab: TabKey) {
  const { view, section } = DESTINATIONS[tab];
  return prepareOnPress(() => preloadLifeOSView(view, section));
}

export function openDestination(tab: TabKey): void {
  const { view, section } = DESTINATIONS[tab];
  window.dispatchEvent(new CustomEvent("lifeos:open-screen", { detail: { view, section } }));
}

export function tabFor(view: AppView, section: UtdSection): TabId {
  if (view === "home") return "home";
  if (view === "upcoming") return "calendar";
  if (view === "roommates") return "chores";
  if (view === "tide") return "tide";
  if (view === "utd" && section !== "hours") return section;
  return "more";
}

function currentUtdSection(): UtdSection {
  const hash = typeof window === "undefined" ? "" : window.location.hash.slice(1);
  return hash === "gym" || hash === "hours" ? hash : "dining";
}

// Keep the label and hit target still. Only the selected glyph moves, and only
// on a deliberate choice (including a re-tap), never on startup or reordering.
const gestures: Record<TabKey, string[]> = {
  gym: ["translateY(2px) rotate(-12deg) scale(.9)", "translateY(-4px) rotate(38deg)", "translateY(1px) rotate(-5deg)"],
  calendar: ["scaleY(.8) rotate(-10deg)", "translateY(-3px) rotate(9deg)", "rotate(-3deg)"],
  chores: ["scale(.86)", "scale(1.1)"],
  dining: ["translateY(1px) scale(.9)", "translateY(-2px) rotate(-6deg)", "rotate(3deg)"],
  tide: ["translate(-2px, 1px) rotate(-12deg)", "translateY(-4px) rotate(12deg)", "translate(2px, 2px) rotate(24deg)"],
  home: ["translateY(2px) scale(1.08, .8)", "translateY(-3px) scale(.94, 1.12)", "scale(1.04, .96)"],
  hours: ["rotate(-20deg)", "rotate(24deg)", "rotate(-5deg)"],
  todo: ["translateX(-2px) rotate(-9deg)", "translate(2px, -2px) rotate(7deg)", "translateX(-1px)"],
  settings: ["rotate(-52deg)", "rotate(6deg)"],
};

function DockIcon({ tab, selected }: { tab: TabKey; selected: boolean }) {
  const Icon = DESTINATIONS[tab].icon;
  const strokeWidth = selected ? 2.25 : 1.9;
  if (tab === "gym" || tab === "calendar" || tab === "settings") return <Icon size={19} strokeWidth={strokeWidth} />;
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      {tab === "home" && <>
        <path d="M3 10 12 3l9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
        <path data-detail="door" d="M9 21v-8h6v8" />
      </>}
      {tab === "hours" && <>
        <circle cx="12" cy="12" r="9.5" />
        <path d="M12 12l4 2" />
        <path data-detail="hand" d="M12 12V6" />
      </>}
      {tab === "todo" && <>
        <path d="M16 6V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10M7 8h5M7 12h2" />
        <path data-detail="pen" d="M20 7 11 16l-1 3 3-1 9-9Z" />
      </>}
      {tab === "chores" && <>
        <path d="M11 6h10M11 17h10M2 17l2 2 4-5" />
        <path data-detail="check" d="M2 6l2 2 4-5" />
      </>}
      {tab === "dining" && <>
        <path d="M3 3v5a3 3 0 0 0 6 0V3M6 3v18" />
        <path data-detail="knife" d="M19 21V3c-3 1-5 5-5 10h5" />
      </>}
      {tab === "tide" && <>
        <path d="M6 15c4-2 5-10 12-8 4 1 5 6 2 9-4 4-10 3-14-1ZM11 10l-1-5q4 0 5 2.5" />
        <path data-detail="tail" d="M6 15Q1 15 2 10q4 1 4 5Zm0 0q-3 0-4 4 4 0 4-4Z" />
        <path d="M17.5 11.5h.1" />
      </>}
    </svg>
  );
}

interface NavigationProps {
  activeView: AppView;
  onChange(view: AppView): void;
  onUtdShortcut(section: UtdSection): void;
  profileName: string;
  tabs?: TabKey[];
  onTabsChange?(tabs: TabKey[]): void;
  /** The sidebar also lists the screens that are not tabs. */
  sidebar?: boolean;
}

interface Drag { tab: TabKey; index: number; x: number; y: number; dx: number; dy: number; centers: Array<{ x: number; y: number }> }

function scrollActiveToTop() {
  const behavior: ScrollBehavior = prefersStill() ? "auto" : "smooth";
  // Gym and Dining scroll inside the UTD hub; the other tabs scroll the workspace.
  document.querySelectorAll(".workspace, .utd-hub_content").forEach((element) => element.scrollTo({ top: 0, behavior }));
}

export function Navigation({ activeView, onChange, onUtdShortcut, profileName, tabs = DEFAULT_PREFERENCES.tabs, onTabsChange, sidebar = false }: NavigationProps) {
  const start = useRef<{ x: number; y: number; pointerId: number; index: number } | null>(null);
  const suppressClick = useRef(false);
  const earlyTouchButton = useRef<HTMLButtonElement | null>(null);
  const [section, setSection] = useState<UtdSection>("dining");
  const accentTab = tabFor(activeView, section);
  const current = tabKeyFor(activeView, section);
  const { main, rest } = sidebarOrder(tabs);
  const active: TabKey | "profile" = sidebar || tabs.includes(current) ? current : "profile";
  /** The number key that opens it (command-palette.tsx). */
  const shortcut = (tab: TabKey) => <kbd aria-hidden="true">{[...main, ...rest].indexOf(tab) + 1}</kbd>;
  const navRef = useRef<HTMLElement>(null);
  const [editing, setEditing] = useState(false);
  const [incoming, setIncoming] = useState<TabKey | null>(null);
  const [drag, setDragState] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const lensRef = useRef<HTMLSpanElement>(null);
  const lens = useRef<DockLens | null>(null);
  /** A finger is sliding along the bar; the tab under it, if any, opens when it lifts. */
  const sliding = useRef<{ over: HTMLElement | null } | null>(null);
  const slots = () => [...navRef.current!.querySelectorAll<HTMLElement>("[data-slot]")];
  const restLens = (flow = true) => {
    // A screen that isn't a tab has no place in the bar, so nothing is lit.
    const slot = active === "profile" ? null : navRef.current?.querySelectorAll<HTMLElement>("[data-slot]")[tabs.indexOf(active)];
    lens.current?.moveTo(slot ?? null, flow);
  };
  const latestRest = useRef(restLens);
  const setDrag = (next: Drag | null) => { dragRef.current = next; setDragState(next); };
  /** The order on screen. The DOM order stays put during a drag, or the finger would lose its button. */
  const order = drag ? moveTab(tabs, drag.tab, drag.index) : tabs;

  function cancelHold() {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
  }
  useEffect(() => cancelHold, []);

  const finishEditing = useCallback(() => {
    dragRef.current = null;
    setDragState(null);
    setIncoming(null);
    setEditing(false);
  }, []);

  /** Done and Escape take the focused button away, so a tab gets the focus back. */
  const leaveEditor = useCallback(() => {
    const nav = navRef.current;
    if (nav && document.activeElement?.closest(".nav-editor, .nav-remove") && nav.contains(document.activeElement)) {
      (nav.querySelector<HTMLElement>('button[data-index][data-active="true"]') ?? nav.querySelector<HTMLElement>("button[data-index]"))?.focus({ preventScroll: true });
    }
    finishEditing();
  }, [finishEditing]);

  useEffect(() => {
    const open = () => {
      // Both copies hear this; only the visible one opens.
      if (navRef.current?.getClientRects().length) setEditing(true);
    };
    window.addEventListener(EDIT_TABS_EVENT, open);
    return () => window.removeEventListener(EDIT_TABS_EVENT, open);
  }, []);

  useEffect(() => {
    if (!editing) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") leaveEditor(); };
    const onOutside = (event: PointerEvent) => {
      if (!navRef.current?.contains(event.target as Node)) finishEditing();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onOutside);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onOutside);
    };
  }, [editing, finishEditing, leaveEditor]);

  useLayoutEffect(() => {
    if (!lensRef.current || !navRef.current) return;
    lens.current ??= createDockLens(navRef.current, lensRef.current);
    latestRest.current = restLens;
    restLens();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the lens follows what is open and where its tab is
  }, [active, tabs]);
  useEffect(() => {
    if (!lensRef.current || typeof ResizeObserver === "undefined") return;
    // Only for a bar that changed size. A new observer always reports once, which would stop the flow.
    let width = -1;
    const observer = new ResizeObserver(() => {
      if (navRef.current?.offsetWidth === width) return;
      width = navRef.current?.offsetWidth ?? -1;
      latestRest.current(false);
    });
    observer.observe(navRef.current!);
    return () => observer.disconnect();
  }, []);

  function slideTo(x: number) {
    const over = lens.current?.follow(x, slots()) ?? null;
    if (over === sliding.current?.over) return;
    sliding.current?.over?.removeAttribute("data-under");
    over?.setAttribute("data-under", "");
    if (sliding.current) playHaptic("selection");
    sliding.current = { over };
  }
  function changeTabs(next: TabKey[], message: string) {
    setIncoming(null);
    if (next.join() === tabs.join()) return;
    playHaptic("confirm");
    onTabsChange?.(next);
    setAnnouncement(message);
  }

  function pickUp(tab: TabKey, x: number, y: number, pointerId: number) {
    // Keep following a finger or mouse that leaves the bar.
    try { navRef.current!.setPointerCapture(pointerId); } catch { /* The pointer is already up. */ }
    const slots = [...navRef.current!.querySelectorAll<HTMLElement>("[data-slot]")];
    const centers = slots.map((slot) => {
      const box = slot.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    });
    setDrag({ tab, index: tabs.indexOf(tab), x, y, dx: 0, dy: 0, centers });
  }

  function dragTo(x: number, y: number) {
    const held = dragRef.current;
    if (!held) return;
    const distance = (center: { x: number; y: number }) => Math.hypot(center.x - x, center.y - y);
    const index = held.centers.reduce((best, center, at) => distance(center) < distance(held.centers[best]) ? at : best, held.index);
    if (index !== held.index) playHaptic("selection");
    setDrag({ ...held, index, dx: x - held.x, dy: y - held.y });
  }

  function drop() {
    const held = dragRef.current;
    if (!held) return;
    if (held.index !== tabs.indexOf(held.tab)) {
      changeTabs(moveTab(tabs, held.tab, held.index), `${DESTINATIONS[held.tab].label} moved to position ${held.index + 1}`);
    }
    setDrag(null);
    window.setTimeout(() => { suppressClick.current = false; }, 350);
  }

  function slotStyle(tab: TabKey): CSSProperties | undefined {
    if (!drag) return undefined;
    const from = drag.centers[tabs.indexOf(tab)];
    const to = drag.centers[order.indexOf(tab)];
    const held = tab === drag.tab;
    // The held tab follows the finger along the bar; the others slide into their new places.
    const row = new Set(drag.centers.map((center) => Math.round(center.y))).size === 1;
    const x = held ? (row ? drag.dx : 0) : to.x - from.x;
    const y = held ? (row ? 0 : drag.dy) : to.y - from.y;
    return { transform: `translate(${x}px, ${y}px)` };
  }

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
    document.documentElement.dataset.lifeosTab = accentTab;
  }, [accentTab]);

  const feedback = useRef<Animation[]>([]);
  function animateChoice(tab: TabKey) {
    if (sidebar) return;
    for (const animation of feedback.current) animation.cancel();
    feedback.current = [];
    const icon = navRef.current?.querySelector<SVGSVGElement>(`button[data-index="${tabs.indexOf(tab)}"] svg`);
    if (!icon?.animate || prefersStill()) return;
    const timing = motionToken(tab === "gym" || tab === "tide" ? "--t-sheet" : "--t-state");
    const play = (target: SVGElement, poses: string[]) => {
      feedback.current.push(target.animate([...poses, "none"].map(transform => ({ transform })), timing));
    };
    play(icon, gestures[tab]);
    const detail = icon.querySelector<SVGElement>("[data-detail]");
    if (detail) {
      if (tab === "home") play(detail, ["scaleX(.25)", "scaleX(1.15)"]);
      if (tab === "hours") play(detail, ["rotate(-90deg)", "rotate(10deg)"]);
      if (tab === "todo") play(detail, ["translate(-2px, -2px)", "translateX(2px)"]);
      if (tab === "chores") play(detail, ["scale(.1)", "scale(1.3)"]);
      if (tab === "dining") play(detail, ["translateX(-1px)", "translateX(2px) rotate(18deg)"]);
      if (tab === "tide") play(detail, ["rotate(28deg)", "rotate(-30deg)"]);
    }
  }

  function isCurrentTab(tab: TabKey) {
    if (tab !== active || activeView === "stats") return false;
    // History changes synchronously. During a lazy load React can still show
    // the previous screen, and tapping it again should take us back there.
    const route = new URLSearchParams(window.location.search).get("view");
    const item = DESTINATIONS[tab];
    return (!route || route === item.view) && (!item.section || item.section === currentUtdSection());
  }

  function openTab(tab: TabKey) {
    const item = DESTINATIONS[tab];
    playHaptic("selection");
    // Like an iOS tab bar, tapping the tab you're already on returns to the top.
    if (isCurrentTab(tab)) {
      scrollActiveToTop();
      return;
    }
    if (item.section) {
      setSection(item.section);
      onUtdShortcut(item.section);
    } else onChange(item.view);
  }

  function choose(tab: TabKey) {
    // Give feedback in the input task, even if React suspends on a cold tab.
    if (!sidebar) lens.current?.moveTo(slots()[tabs.indexOf(tab)] ?? null);
    animateChoice(tab);
    openTab(tab);
  }

  const stepTab = useEffectEvent((direction: number) => {
    if (active === "profile" || editing) return;
    const next = tabs[tabs.indexOf(active) + direction];
    if (next) choose(next);
  });

  useEffect(() => {
    if (sidebar || editing || active === "profile") return;
    let start: { x: number; y: number; time: number; target: Element } | null = null;
    const cancel = () => { start = null; };
    const begin = (event: TouchEvent) => {
      cancel();
      const target = event.target;
      if (event.touches.length !== 1 || document.documentElement.dataset.lifeosStandalone !== "true"
        || !(target instanceof Element) || !target.closest(".workspace")
        || target.closest("button, a, input, textarea, select, summary, label, [contenteditable], [role=button], [data-lifeos-task-row], [data-no-tab-swipe], .tide-stage, .gym-surface_shell, .sheet-backdrop, dialog")) return;
      const { clientX: x, clientY: y } = event.touches[0];
      if (x > 36 && x < innerWidth - 36) start = { x, y, time: event.timeStamp, target };
    };
    const end = (event: TouchEvent) => {
      const origin = start;
      cancel();
      if (!origin || event.touches.length || event.timeStamp - origin.time > 600 || !event.changedTouches.length) return;
      const dx = event.changedTouches[0].clientX - origin.x;
      const dy = event.changedTouches[0].clientY - origin.y;
      if (Math.abs(dx) < Math.max(64, innerWidth * .18, Math.abs(dy) * 2)
        || document.documentElement.dataset.lifeosKeyboard === "true" || !navRef.current?.offsetWidth
        || document.querySelector('[aria-modal="true"], dialog[open], .sheet-backdrop')) return;
      for (let node: Element | null = origin.target; node && !node.matches(".workspace"); node = node.parentElement) {
        if (node.scrollWidth > node.clientWidth && /auto|scroll/.test(getComputedStyle(node).overflowX)) return;
      }
      stepTab(dx < 0 ? 1 : -1);
    };
    document.addEventListener("touchstart", begin, { passive: true });
    document.addEventListener("touchend", end, { passive: true });
    document.addEventListener("touchcancel", cancel);
    return () => {
      document.removeEventListener("touchstart", begin);
      document.removeEventListener("touchend", end);
      document.removeEventListener("touchcancel", cancel);
    };
  }, [active, editing, sidebar]);

  function endSlide(open: boolean) {
    const over = sliding.current?.over;
    over?.removeAttribute("data-under");
    sliding.current = null;
    const index = over ? slots().indexOf(over) : -1;
    if (open && index >= 0 && !isCurrentTab(tabs[index])) choose(tabs[index]);
    else restLens();
  }

  function openProfiles() {
    if (editing) return;
    playHaptic("selection");
    window.dispatchEvent(new Event("lifeos:open-profiles"));
  }

  function onPointerDown(event: ReactPointerEvent<HTMLElement>) {
    if (event.isPrimary === false) return;
    earlyTouchButton.current = null;
    suppressClick.current = false;
    const button = (event.target as Element).closest<HTMLButtonElement>("button[data-index]");
    const tab = tabs[Number(button?.dataset.index)];
    if (tab && onTabsChange && event.button === 0) {
      const { clientX, clientY, pointerId } = event;
      if (editing) pickUp(tab, clientX, clientY, pointerId);
      else {
        cancelHold();
        hold.current = { x: clientX, y: clientY, timer: window.setTimeout(() => {
          hold.current = null;
          start.current = null;
          suppressClick.current = true;
          playHaptic("success");
          setEditing(true);
          pickUp(tab, clientX, clientY, pointerId);
        }, HOLD_MS) };
      }
    }
    if (editing || event.pointerType !== "touch" || !event.currentTarget.closest(".mobile-nav-wrap")) return;
    start.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId, index: Number(button?.dataset.index ?? -1) };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLElement>) {
    if (event.isPrimary === false) return;
    if (dragRef.current) { dragTo(event.clientX, event.clientY); return; }
    // A finger that travels is sliding along the bar, not holding a tab.
    if (hold.current && Math.hypot(event.clientX - hold.current.x, event.clientY - hold.current.y) > 10) cancelHold();
    const origin = start.current;
    if (!origin || origin.pointerId !== event.pointerId || !lens.current) return;
    if (!sliding.current) {
      const dx = Math.abs(event.clientX - origin.x);
      if (dx < 8 || dx < Math.abs(event.clientY - origin.y)) return;
      cancelHold();
      playHaptic("selection");
      try { navRef.current!.setPointerCapture(event.pointerId); } catch { /* The pointer is already up. */ }
    }
    slideTo(event.clientX);
  }

  function onPointerUp(event: ReactPointerEvent<HTMLElement>) {
    if (event.isPrimary === false) return;
    cancelHold();
    if (dragRef.current) { drop(); return; }
    const origin = start.current;
    start.current = null;
    if (!origin || origin.pointerId !== event.pointerId) return;
    if (sliding.current) {
      suppressClick.current = true;
      endSlide(true);
      window.setTimeout(() => { suppressClick.current = false; }, 350);
      return;
    }
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    if (Math.abs(dx) <= 10 && Math.abs(dy) <= 10) {
      const button = (event.target as Element).closest<HTMLButtonElement>("button[data-index]");
      const tab = tabs[Number(button?.dataset.index)];
      if (tab && Number(button?.dataset.index) === origin.index) {
        earlyTouchButton.current = button;
        choose(tab);
      }
      return;
    }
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
    const tab = tabs[Number((event.target as HTMLElement).closest<HTMLElement>("button[data-index]")?.dataset.index)];
    if (editing && tab) {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      if (step !== undefined) {
        event.preventDefault();
        const to = Math.min(tabs.length - 1, Math.max(0, tabs.indexOf(tab) + step));
        changeTabs(moveTab(tabs, tab, to), `${DESTINATIONS[tab].label} moved to position ${to + 1}`);
      } else if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        remove(tab);
      }
      return;
    }
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
    const index = buttons.findIndex((button) => button === (event.target as HTMLElement).closest("button"));
    if (index < 0) return;
    const next = { ArrowRight: index + 1, ArrowDown: index + 1, ArrowLeft: index - 1, ArrowUp: index - 1, Home: 0, End: buttons.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    buttons[(next + buttons.length) % buttons.length].focus();
  }

  function remove(tab: TabKey) {
    if (tabs.length < 2) return;
    // The removed button can't keep focus, so hand it to a neighbor.
    const at = tabs.indexOf(tab);
    navRef.current?.querySelector<HTMLElement>(`button[data-index="${at === 0 ? 1 : at - 1}"]`)?.focus({ preventScroll: true });
    changeTabs(tabs.filter((item) => item !== tab), `${DESTINATIONS[tab].label} removed`);
  }

  /** A sidebar screen that is not one of the movable tabs. */
  function extra(tab: TabKey) {
    const { label, icon: Icon, view, section: part } = DESTINATIONS[tab];
    const selected = tab === active;
    return (
      <button key={tab} type="button" className={styles.item + " nav-item"} data-active={selected} aria-current={selected ? "page" : undefined} aria-label={label}
        onPointerEnter={() => { if (view) preloadLifeOSView(view, part); }} onClick={() => openTab(tab)}>
        <span className={styles.glyph} aria-hidden="true"><Icon size={19} strokeWidth={selected ? 2.25 : 1.9} /></span>
        <span className={styles.label}>{label}</span>{shortcut(tab)}
      </button>
    );
  }

  const addable = TAB_KEYS.filter((tab) => !tabs.includes(tab));
  const full = tabs.length >= MAX_TABS;
  const swap = full && incoming && addable.includes(incoming) ? incoming : null;
  function selectChoice(tab: TabKey) {
    const label = DESTINATIONS[tab].label;
    if (swap) {
      changeTabs(tabs.map((entry) => entry === tab ? swap : entry), `${DESTINATIONS[swap].label} replaced ${label}`);
    } else if (full) {
      playHaptic("selection");
      setIncoming(tab);
      setAnnouncement(`Choose a tab to replace with ${label}`);
    } else {
      changeTabs([...tabs, tab], `${label} added`);
    }
  }

  return (
    <nav ref={navRef} data-editing={editing || undefined} data-dragging={drag ? "" : undefined} className={styles.nav + " primary-nav"} data-lifeos-haptic="manual"
      aria-label="Primary navigation" data-active-view={activeView} data-active-tab={active}
      data-swipe-navigation="true"
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
      onPointerCancel={(event) => { if (event.isPrimary === false) return; start.current = null; cancelHold(); setDrag(null); if (sliding.current) endSlide(false); }}
      onContextMenu={(event) => {
        if (!onTabsChange || !(event.target as Element).closest("button[data-index]")) return;
        event.preventDefault();
        if (!editing) playHaptic("success");
        setEditing(true);
      }}
      onClickCapture={onClickCapture} onKeyDown={onKeyDown}>
      {!sidebar && <span ref={lensRef} className="nav-lens" aria-hidden="true" />}
      {sidebar && !tabs.includes("home") && !editing && extra("home")}
      {sidebar && !tabs.includes("home") && editing && <span className="nav-home-space" aria-hidden="true" />}
      {tabs.map((tab, index) => {
        const item = DESTINATIONS[tab];
        const Icon = item.icon;
        const selected = tab === active;
        const preload = () => preloadLifeOSView(item.view, item.section);
        return (
          <span key={tab} className="nav-slot" data-slot="" data-held={drag?.tab === tab || undefined} style={slotStyle(tab)}>
            <button type="button" className={styles.item + " nav-item"}
              data-index={index} data-view={item.view} data-section={item.section ?? ""}
              data-active={selected} aria-current={selected ? "page" : undefined}
              aria-label={editing ? `${item.label}, position ${index + 1} of ${tabs.length}. Arrow keys move it.` : item.label}
              onPointerEnter={preload} onFocus={preload} onTouchStart={preload}
              onClick={() => { if (!editing) choose(tab); }}>
              <span className={styles.glyph} aria-hidden="true">
                {sidebar ? <Icon size={19} strokeWidth={selected ? 2.25 : 1.9} /> : <DockIcon tab={tab} selected={selected} />}
              </span>
              <span className={styles.label}>{item.label}</span>{sidebar && !editing && shortcut(tab)}
            </button>
            {editing && tabs.length > 1 && (
              <button type="button" className="nav-remove" aria-label={`Remove ${item.label}`} onClick={() => remove(tab)}>
                <Minus size={13} strokeWidth={3} aria-hidden="true" />
              </button>
            )}
          </span>
        );
      })}
      {sidebar && !editing && rest.length > 0 && <><hr aria-hidden="true" />{rest.map(extra)}</>}
      {sidebar && !editing && <button type="button" className={styles.item + " nav-item lifeos-profile-avatar-item"} data-active={active === "profile"}
        aria-label={`Profile and more, current profile ${profileName}`} onClick={openProfiles}>
        <span className="lifeos-profile-avatar-dot" aria-hidden="true">{profileName.charAt(0)}</span>
        <span className={styles.label}>{profileName}</span>
      </button>}
      {editing && (
        <section className="nav-editor" aria-label="Edit tabs">
          <header>
            <strong>Edit tabs</strong>
            <span>{tabs.length} of {MAX_TABS}</span>
            <button type="button" className="lifeos-action button-primary" onClick={() => { playHaptic("success"); leaveEditor(); }}>Done</button>
          </header>
          <small>{swap ? `Which tab should ${DESTINATIONS[swap].label} replace?` : full ? "Drag to reorder or choose a swap below." : "Drag to reorder or add a tab below."}</small>
          <div className="nav-editor_choices">
            {(swap ? tabs : addable).map((tab) => {
              const { icon: Icon, label } = DESTINATIONS[tab];
              const Action = full ? ArrowLeftRight : Plus;
              return (
                <button type="button" key={tab} aria-label={swap ? `Replace ${label} with ${DESTINATIONS[swap].label}` : full ? `Swap in ${label}` : `Add ${label}`}
                  onClick={() => selectChoice(tab)}>
                  <Icon size={17} aria-hidden="true" /> {label} <Action size={14} aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <button type="button" className="nav-editor_reset" onClick={() => swap ? setIncoming(null) : changeTabs([...DEFAULT_PREFERENCES.tabs], "Tabs reset")}>
            {swap ? "Cancel swap" : "Reset to default"}
          </button>
        </section>
      )}
      <span className="lifeos-visually-hidden" aria-live="polite">{announcement}</span>
    </nav>
  );
}

/** Who you are, at the top right of a phone's screens. It leaves with the page when that scrolls. */
export function ProfileCorner({ profileName, current }: { profileName: string; /** The screen isn't a tab: it was opened from here. */ current: boolean }) {
  return (
    <div className="profile-corner">
      <button type="button" data-active={current || undefined} aria-label={`Profile and more, current profile ${profileName}`}
        onClick={() => { playHaptic("selection"); window.dispatchEvent(new Event("lifeos:open-profiles")); }}>
        <span aria-hidden="true">{profileName.charAt(0)}</span>
      </button>
    </div>
  );
}

export function moveTab(tabs: TabKey[], tab: TabKey, index: number): TabKey[] {
  const rest = tabs.filter((item) => item !== tab);
  rest.splice(index, 0, tab);
  return rest;
}
