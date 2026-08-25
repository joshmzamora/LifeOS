"use client";

import {
  CalendarDays,
  Droplets,
  Dumbbell,
  LayoutGrid,
  ListChecks,
  NotebookPen,
  Plus,
  School,
  Settings,
  Sun,
  UsersRound,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  LIFEOS_CORE_NAVIGATE_EVENT,
  LIFEOS_CORE_VIEW_CHANGED_EVENT,
  type AppView,
} from "@/components/navigation";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import styles from "./unified-mobile-navigation.module.css";

type UnifiedView = AppView | "utd" | "health" | "gym" | "notes" | "profiles";
type TabId = "today" | "calendar" | "todo" | "apps";

const MOBILE_CALENDAR_VIEW_KEY = "lifeos.calendar.outlook-view.mobile.v1";

const TABS: Array<{ id: TabId; label: string; icon: typeof CalendarDays }> = [
  { id: "today", label: "Today", icon: Sun },
  { id: "calendar", label: "Calendar", icon: CalendarDays },
  { id: "todo", label: "To Do", icon: ListChecks },
  { id: "apps", label: "More", icon: LayoutGrid },
];

function readActiveView(): UnifiedView {
  const root = document.documentElement;
  if (root.dataset.lifeosProfilesView === "true") return "profiles";
  if (root.dataset.lifeosNotesView === "true") return "notes";
  if (root.dataset.lifeosHealthView === "true") return "health";
  if (root.dataset.lifeosGymView === "true") return "gym";
  if (root.dataset.lifeosUtdView === "true") return "utd";
  const core = root.dataset.lifeosActiveView;
  if (core === "today" || core === "todo" || core === "week" || core === "inbox" || core === "settings") return core;
  return "today";
}

function tabForView(view: UnifiedView): TabId {
  if (view === "today") return "today";
  if (view === "week") return "calendar";
  if (view === "todo") return "todo";
  return "apps";
}

function navigateCore(view: AppView): void {
  window.dispatchEvent(new CustomEvent<AppView>(LIFEOS_CORE_NAVIGATE_EVENT, { detail: view }));
}

function activateView(view: UnifiedView): void {
  if (view === "profiles") {
    window.dispatchEvent(new Event("lifeos:close-notes"));
    window.dispatchEvent(new Event("lifeos:close-health"));
    window.dispatchEvent(new Event("lifeos:close-gym"));
    window.dispatchEvent(new Event("lifeos:open-profiles"));
    return;
  }

  window.dispatchEvent(new Event("lifeos:close-profiles"));

  if (view === "notes") {
    window.dispatchEvent(new Event("lifeos:close-health"));
    window.dispatchEvent(new Event("lifeos:close-gym"));
    window.dispatchEvent(new Event("lifeos:open-notes"));
    return;
  }

  if (view === "health") {
    window.dispatchEvent(new Event("lifeos:close-notes"));
    window.dispatchEvent(new Event("lifeos:close-gym"));
    window.dispatchEvent(new Event("lifeos:open-health"));
    return;
  }

  if (view === "gym") {
    window.dispatchEvent(new Event("lifeos:close-notes"));
    window.dispatchEvent(new Event("lifeos:close-health"));
    window.dispatchEvent(new Event("lifeos:open-gym"));
    return;
  }

  window.dispatchEvent(new Event("lifeos:close-notes"));
  window.dispatchEvent(new Event("lifeos:close-health"));
  window.dispatchEvent(new Event("lifeos:close-gym"));

  if (view === "utd") {
    document.querySelector<HTMLButtonElement>('[data-lifeos-utd-nav="true"]')?.click();
    return;
  }

  navigateCore(view);
}

export function UnifiedMobileNavigation() {
  const [utdEnabled, setUtdEnabled] = useState(false);
  const [joshProfileActive, setJoshProfileActive] = useState(false);
  const [activeView, setActiveView] = useState<UnifiedView>("today");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerRef = useRef<HTMLElement>(null);
  const activeTab = drawerOpen ? "apps" : tabForView(activeView);

  useLayoutEffect(() => {
    try {
      if (window.localStorage.getItem(MOBILE_CALENDAR_VIEW_KEY) === null) {
        window.localStorage.setItem(MOBILE_CALENDAR_VIEW_KEY, "three");
      }
    } catch {
      // Calendar view persistence is optional.
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.lifeosUnifiedMobileNav = "true";

    const sync = () => {
      setUtdEnabled(root.dataset.lifeosUtdEnabled === "true");
      setJoshProfileActive(resolvePersonalProfile(window.localStorage)?.id === "josh");
      setActiveView(readActiveView());
    };

    const rootObserver = new MutationObserver(sync);
    rootObserver.observe(root, {
      attributes: true,
      attributeFilter: [
        "data-lifeos-active-view",
        "data-lifeos-utd-enabled",
        "data-lifeos-utd-view",
        "data-lifeos-health-view",
        "data-lifeos-gym-view",
        "data-lifeos-notes-view",
        "data-lifeos-profiles-view",
        "data-lifeos-todo-view",
      ],
    });

    window.addEventListener(LIFEOS_CORE_VIEW_CHANGED_EVENT, sync);
    sync();
    return () => {
      rootObserver.disconnect();
      window.removeEventListener(LIFEOS_CORE_VIEW_CHANGED_EVENT, sync);
      delete root.dataset.lifeosUnifiedMobileNav;
    };
  }, []);

  useEffect(() => {
    const open = () => setDrawerOpen(true);
    const close = () => setDrawerOpen(false);
    const toggle = () => setDrawerOpen((current) => !current);
    window.addEventListener("lifeos:open-mobile-drawer", open);
    window.addEventListener("lifeos:close-mobile-drawer", close);
    window.addEventListener("lifeos:toggle-mobile-drawer", toggle);
    return () => {
      window.removeEventListener("lifeos:open-mobile-drawer", open);
      window.removeEventListener("lifeos:close-mobile-drawer", close);
      window.removeEventListener("lifeos:toggle-mobile-drawer", toggle);
    };
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    const drawer = drawerRef.current;
    if (!drawer) return;

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusableSelector = [
      "button:not([disabled])",
      "a[href]",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      "[tabindex]:not([tabindex='-1'])",
    ].join(",");
    const focusable = Array.from(drawer.querySelectorAll<HTMLElement>(focusableSelector));
    (focusable[0] ?? drawer).focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setDrawerOpen(false);
        return;
      }
      if (event.key !== "Tab") return;

      const items = Array.from(drawer.querySelectorAll<HTMLElement>(focusableSelector));
      if (items.length === 0) {
        event.preventDefault();
        drawer.focus();
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (!drawer.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus();
    };
  }, [drawerOpen]);

  const openDestination = (view: UnifiedView) => {
    setDrawerOpen(false);
    activateView(view);
  };

  return (
    <div className={styles.wrap} data-outlook-mobile-nav="true" data-active-tab={activeTab}>
      {drawerOpen && (
        <>
          <button
            className={styles.drawerBackdrop}
            type="button"
            aria-label="Close apps menu"
            onClick={() => setDrawerOpen(false)}
          />
          <aside
            ref={drawerRef}
            className={styles.drawer}
            role="dialog"
            aria-modal="true"
            aria-label="LifeOS apps"
            tabIndex={-1}
            data-lifeos-more-drawer="true"
          >
            <header className={styles.drawerHeader}>
              <div data-mobile-desktop-drawer-brand="true">
                <span aria-hidden="true">L</span>
                <strong>More</strong>
              </div>
              <button type="button" aria-label="Close apps menu" onClick={() => setDrawerOpen(false)}>
                <Plus aria-hidden="true" size={22} />
              </button>
            </header>

            <nav className={styles.drawerItems} aria-label="LifeOS destinations">
              <button type="button" data-active={activeView === "profiles"} onClick={() => openDestination("profiles")}>
                <UsersRound aria-hidden="true" size={21} />
                <span>Profiles</span>
              </button>
              {joshProfileActive && (
                <button type="button" data-active={activeView === "notes"} onClick={() => openDestination("notes")}>
                  <NotebookPen aria-hidden="true" size={21} />
                  <span>Notes</span>
                </button>
              )}
              <button type="button" data-active={activeView === "health"} onClick={() => openDestination("health")}>
                <Droplets aria-hidden="true" size={21} />
                <span>Health</span>
              </button>
              <button type="button" data-active={activeView === "gym"} onClick={() => openDestination("gym")}>
                <Dumbbell aria-hidden="true" size={21} />
                <span>Gym</span>
              </button>
              {joshProfileActive && utdEnabled && (
                <button type="button" data-active={activeView === "utd"} onClick={() => openDestination("utd")}>
                  <School aria-hidden="true" size={21} />
                  <span>UTD</span>
                </button>
              )}
              <button type="button" data-active={activeView === "settings"} onClick={() => openDestination("settings")}>
                <Settings aria-hidden="true" size={21} />
                <span>Settings</span>
              </button>
            </nav>
          </aside>
        </>
      )}

      <nav className={styles.nav} aria-label="Primary navigation">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={styles.item}
              data-active={active}
              data-lifeos-unified-tab={item.id}
              aria-current={active ? "page" : undefined}
              onClick={() => {
                if (item.id === "apps") {
                  setDrawerOpen((current) => !current);
                  return;
                }
                setDrawerOpen(false);
                if (item.id === "today") activateView("today");
                if (item.id === "calendar") activateView("week");
                if (item.id === "todo") activateView("todo");
              }}
            >
              <Icon aria-hidden="true" size={25} strokeWidth={active ? 2.15 : 1.8} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
