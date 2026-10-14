"use client";

/**
 * Owns UTD Gym/Hours/Dining tab state and scroll; Dining is default.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */
import { profileLocalStorage, profileSessionStorage } from "@/lib/storage/profile-storage";

import { Clock3, Dumbbell, UtensilsCrossed } from "lucide-react";
import { Activity, useId, useLayoutEffect, useRef, useState, type ComponentType, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { utdHubStyles as styles } from "@/components/lifeos-style-classes";

// The UTD destination is already lazy-loaded by the app. Don't add another
// asynchronous bundle boundary between the tab switch and its menu.
import { UtdCampusPanel } from "./utd-campus-panel";

type UtdTab = "gym" | "hours" | "dining";

const UTD_TABS: Array<{
  id: UtdTab;
  label: string;
  detail: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number; "aria-hidden"?: boolean }>;
}> = [
  { id: "gym", label: "Gym", detail: "RCW workouts", icon: Dumbbell },
  { id: "hours", label: "Hours", detail: "What is open", icon: Clock3 },
  { id: "dining", label: "Dining", detail: "DHW menu", icon: UtensilsCrossed },
];


function isUtdTab(value: string): value is UtdTab {
  return UTD_TABS.some((tab) => tab.id === value);
}

export function UtdHub() {
  const tabId = useId();
  const [activeTab, setActiveTab] = useState<UtdTab>("dining");
  const contentRef = useRef<HTMLDivElement>(null);
  const scrollByTab = useRef<Record<UtdTab, number>>({
    gym: 0,
    hours: 0,
    dining: 0,
  });
  const scrollSaveFrame = useRef<number | null>(null);
  const [visited, setVisited] = useState<Set<UtdTab>>(new Set());

  useLayoutEffect(() => {
    try {
      const parsed = JSON.parse(profileSessionStorage().getItem("lifeos.utd-scroll.v1") ?? "{}") as Partial<Record<UtdTab, unknown>>;
      for (const tab of UTD_TABS) {
        const value = parsed[tab.id];
        if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
          scrollByTab.current[tab.id] = value;
        }
      }
    } catch {}

    const restore = () => {
      const hash = location.hash.slice(1);
      const nextTab = isUtdTab(hash) ? hash : "dining";
      setActiveTab(nextTab);
      setVisited((current) => current.has(nextTab) ? current : new Set([...current, nextTab]));
    };

    restore();
    window.addEventListener("popstate", restore);
    window.addEventListener("lifeos:utd-route", restore);
    return () => {
      window.removeEventListener("popstate", restore);
      window.removeEventListener("lifeos:utd-route", restore);
      if (scrollSaveFrame.current !== null) window.cancelAnimationFrame(scrollSaveFrame.current);
    };
  }, []);

  useLayoutEffect(() => {
    try {
      profileLocalStorage().setItem("lifeos.utd-tab.v1", activeTab);
      profileSessionStorage().setItem("lifeos.utd-tab.v1", activeTab);
    } catch {}

    const restoreScroll = () => {
      const content = contentRef.current;
      if (content) content.scrollTop = scrollByTab.current[activeTab] ?? 0;
    };
    const firstFrame = window.requestAnimationFrame(() => {
      restoreScroll();
      window.requestAnimationFrame(restoreScroll);
    });
    const settleTimer = window.setTimeout(restoreScroll, 120);

    return () => {
      window.cancelAnimationFrame(firstFrame);
      window.clearTimeout(settleTimer);
    };
  }, [activeTab]);


  const activeLabel = UTD_TABS.find((tab) => tab.id === activeTab)?.label;

  function persistScrollPositions() {
    if (scrollSaveFrame.current !== null) return;
    scrollSaveFrame.current = window.requestAnimationFrame(() => {
      scrollSaveFrame.current = null;
      try { profileSessionStorage().setItem("lifeos.utd-scroll.v1", JSON.stringify(scrollByTab.current)); } catch {}
    });
  }

  function rememberCurrentScroll(tab = activeTab) {
    const content = contentRef.current;
    if (!content) return;
    scrollByTab.current[tab] = content.scrollTop;
    persistScrollPositions();
  }

  function chooseTab(tab: UtdTab) {
    if (tab === activeTab) return;
    rememberCurrentScroll(activeTab);
    window.history.pushState({ ...window.history.state }, "", `#${tab}`);
    setActiveTab(tab);
    setVisited((current) => current.has(tab) ? current : new Set([...current, tab]));
  }

  function handleTabKeys(event: ReactKeyboardEvent<HTMLElement>) {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();

    const current = UTD_TABS.findIndex((tab) => tab.id === activeTab);
    const nextIndex = event.key === "Home"
      ? 0
      : event.key === "End"
        ? UTD_TABS.length - 1
        : event.key === "ArrowLeft"
          ? (current - 1 + UTD_TABS.length) % UTD_TABS.length
          : (current + 1) % UTD_TABS.length;
    const next = UTD_TABS[nextIndex]?.id;
    if (!next) return;

    const tabList = event.currentTarget;
    chooseTab(next);
    window.requestAnimationFrame(() => {
      tabList.querySelector<HTMLButtonElement>(`[data-utd-tab="${next}"]`)?.focus();
    });
  }

  return (
    <div className={styles.hub}>
      <header className={styles.header}><h1 className="lifeos-page-title">UTD</h1></header>
      <nav className={`${styles.grid} lifeos-segmented`} aria-label="UTD sections" role="tablist" onKeyDown={handleTabKeys}>
        {UTD_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              className={styles.card}
              data-active={active || undefined}
              data-utd-tab={tab.id}
              role="tab"
              id={`${tabId}-${tab.id}`}
              aria-controls={`${tabId}-panel`}
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => chooseTab(tab.id)}
            >
              <Icon size={18} strokeWidth={1.9} aria-hidden />
              <span><strong>{tab.label}</strong><small>{tab.detail}</small></span>
            </button>
          );
        })}
      </nav>

      <div
        className={styles.content}
        id={`${tabId}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabId}-${activeTab}`}
        ref={contentRef}
        onScroll={() => rememberCurrentScroll()}
      >
        <div className={styles.contentHeading}>{activeLabel}</div>
        {(activeTab === "gym" || visited.has("gym")) && <Activity mode={activeTab === "gym" ? "visible" : "hidden"}><div className="lifeos-content-panel"><UtdCampusPanel part="gym" /></div></Activity>}
        {(["hours", "dining"] as const).map(tab => (activeTab === tab || visited.has(tab)) && (
          <Activity key={tab} mode={activeTab === tab ? "visible" : "hidden"}><div className="lifeos-content-panel">
            <UtdCampusPanel part={tab} onOpenDining={() => chooseTab("dining")} />
          </div></Activity>
        ))}
      </div>
    </div>
  );
}
