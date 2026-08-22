"use client";

import {
  CalendarDays,
  Dumbbell,
  Inbox,
  LayoutGrid,
  ListChecks,
  Menu,
  NotebookPen,
  School,
  Settings,
  Sun,
} from "lucide-react";
import { useEffect, useState } from "react";
import styles from "./unified-mobile-navigation.module.css";

type UnifiedView = "today" | "todo" | "week" | "inbox" | "utd" | "gym" | "notes" | "settings";
type TabId = "inbox" | "calendar" | "todo" | "apps";

const CORE_INDEX: Record<Exclude<UnifiedView, "utd" | "gym" | "notes">, number> = {
  today: 0,
  todo: 1,
  week: 2,
  inbox: 3,
  settings: 4,
};

const TABS: Array<{ id: TabId; label: string; icon: typeof Inbox }> = [
  { id: "inbox", label: "Inbox", icon: Inbox },
  { id: "calendar", label: "Calendar", icon: CalendarDays },
  { id: "todo", label: "To Do", icon: ListChecks },
  { id: "apps", label: "Apps", icon: LayoutGrid },
];

function readActiveView(): UnifiedView {
  if (document.documentElement.dataset.lifeosNotesView === "true") return "notes";
  if (document.documentElement.dataset.lifeosGymView === "true") return "gym";
  if (document.documentElement.dataset.lifeosUtdView === "true") return "utd";
  const core = document.querySelector<HTMLElement>(".mobile-nav-wrap .primary-nav")?.dataset.activeView;
  if (core === "today" || core === "todo" || core === "week" || core === "inbox" || core === "settings") return core;
  return "today";
}

function tabForView(view: UnifiedView): TabId {
  if (view === "inbox") return "inbox";
  if (view === "week") return "calendar";
  if (view === "todo") return "todo";
  return "apps";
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

export function UnifiedMobileNavigation() {
  const [utdEnabled, setUtdEnabled] = useState(false);
  const [activeView, setActiveView] = useState<UnifiedView>("today");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const activeTab = drawerOpen ? "apps" : tabForView(activeView);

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
      attributeFilter: [
        "data-lifeos-utd-enabled",
        "data-lifeos-utd-view",
        "data-lifeos-gym-view",
        "data-lifeos-notes-view",
        "data-lifeos-todo-view",
      ],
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
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  const openDestination = (view: UnifiedView) => {
    setDrawerOpen(false);
    activateView(view);
  };

  return (
    <div className={styles.wrap} data-outlook-mobile-nav="true">
      {drawerOpen && (
        <>
          <button
            className={styles.drawerBackdrop}
            type="button"
            aria-label="Close apps menu"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className={styles.drawer} aria-label="LifeOS apps">
            <header className={styles.drawerHeader}>
              <button type="button" aria-label="Close apps menu" onClick={() => setDrawerOpen(false)}>
                <Menu aria-hidden="true" size={25} />
              </button>
              <button type="button" aria-label="Open settings" onClick={() => openDestination("settings")}>
                <Settings aria-hidden="true" size={27} />
              </button>
            </header>

            <nav className={styles.drawerItems} aria-label="LifeOS destinations">
              <button type="button" data-active={activeView === "today"} onClick={() => openDestination("today")}>
                <Sun aria-hidden="true" size={24} />
                <span>My Day</span>
              </button>
              <button type="button" data-active={activeView === "todo"} onClick={() => openDestination("todo")}>
                <ListChecks aria-hidden="true" size={24} />
                <span>To Do</span>
              </button>
              <button type="button" data-active={activeView === "week"} onClick={() => openDestination("week")}>
                <CalendarDays aria-hidden="true" size={24} />
                <span>Calendar</span>
              </button>
              <button type="button" data-active={activeView === "inbox"} onClick={() => openDestination("inbox")}>
                <Inbox aria-hidden="true" size={24} />
                <span>Inbox</span>
              </button>

              <span className={styles.drawerDivider} aria-hidden="true" />

              <button type="button" data-active={activeView === "notes"} onClick={() => openDestination("notes")}>
                <NotebookPen aria-hidden="true" size={24} />
                <span>Notes</span>
              </button>
              <button type="button" data-active={activeView === "gym"} onClick={() => openDestination("gym")}>
                <Dumbbell aria-hidden="true" size={24} />
                <span>Gym</span>
              </button>
              {utdEnabled && (
                <button type="button" data-active={activeView === "utd"} onClick={() => openDestination("utd")}>
                  <School aria-hidden="true" size={24} />
                  <span>UTD</span>
                </button>
              )}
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
              aria-current={active ? "page" : undefined}
              onClick={() => {
                if (item.id === "apps") {
                  setDrawerOpen((current) => !current);
                  return;
                }
                setDrawerOpen(false);
                if (item.id === "inbox") activateView("inbox");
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
