"use client";

import dynamic from "next/dynamic";
import { Bus, Car, Clock3, Dumbbell, ExternalLink, MapPin, UtensilsCrossed } from "lucide-react";
import { Activity, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { LifeOSPart as LegacyLifeOSPart } from "./lifeos-four-part-shell-legacy";
import styles from "./utd-five-tab-hub.module.css";

const RoommatesView = dynamic(() => import("@/components/roommates-view").then((module) => module.RoommatesView));
const LegacyLifeOSFourPartShell = dynamic(() => import("./lifeos-four-part-shell-legacy").then((module) => module.LifeOSFourPartShell));

export type LifeOSPart = LegacyLifeOSPart;

type UtdTab = "gym" | "hours" | "dining";

interface LifeOSFourPartShellProps {
  embedded?: boolean;
  showTracker?: boolean;
  section?: "gym" | "utd";
}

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

const UTD_LINKS = [
  { label: "Campus map", detail: "Buildings", href: "https://map.utdallas.edu/", icon: MapPin },
  { label: "Parking", detail: "Garages", href: "https://services.utdallas.edu/transit/park/", icon: Car },
  { label: "Transit", detail: "Comet Cruiser", href: "https://services.utdallas.edu/transit/cruiser/", icon: Bus },
] as const;

function isUtdTab(value: string): value is UtdTab {
  return UTD_TABS.some((tab) => tab.id === value);
}

export function LifeOSFourPartShell(props: LifeOSFourPartShellProps = {}) {
  // The old standalone Gym route is now the Roommates top-level slot.
  // UTD Gym still renders the legacy Gym surface directly inside UtdFiveTabHub.
  if (props.section === "gym") return <RoommatesView />;
  if (props.section !== "utd") return <LegacyLifeOSFourPartShell {...props} />;
  return <UtdFiveTabHub />;
}

function UtdFiveTabHub() {
  const [activeTab, setActiveTab] = useState<UtdTab>("hours");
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
      const parsed = JSON.parse(sessionStorage.getItem("lifeos.utd-scroll.v1") ?? "{}") as Partial<Record<UtdTab, unknown>>;
      for (const tab of UTD_TABS) {
        const value = parsed[tab.id];
        if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
          scrollByTab.current[tab.id] = value;
        }
      }
    } catch {}

    const restore = () => {
      let saved = "hours";
      try {
        saved = localStorage.getItem("lifeos.utd-tab.v1")
          ?? sessionStorage.getItem("lifeos.utd-tab.v1")
          ?? saved;
      } catch {}
      const hash = location.hash.slice(1);
      const nextTab = isUtdTab(hash) ? hash : isUtdTab(saved) ? saved : "hours";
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
      localStorage.setItem("lifeos.utd-tab.v1", activeTab);
      sessionStorage.setItem("lifeos.utd-tab.v1", activeTab);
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


  const activeLabel = useMemo(
    () => UTD_TABS.find((tab) => tab.id === activeTab)?.label,
    [activeTab],
  );

  function persistScrollPositions() {
    if (scrollSaveFrame.current !== null) return;
    scrollSaveFrame.current = window.requestAnimationFrame(() => {
      scrollSaveFrame.current = null;
      try { sessionStorage.setItem("lifeos.utd-scroll.v1", JSON.stringify(scrollByTab.current)); } catch {}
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
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <span>UT Dallas</span>
          <h1>UTD</h1>
          <p>What’s open, what’s serving, and your next workout.</p>
        </div>
        <nav className={styles.campusLinks} aria-label="UTD campus shortcuts">
          {UTD_LINKS.map((link) => {
            const Icon = link.icon;
            return <a key={link.label} href={link.href} target="_blank" rel="noreferrer">
              <Icon size={16} strokeWidth={1.9} aria-hidden />
              <span><strong>{link.label}</strong><small>{link.detail}</small></span>
              <ExternalLink size={11} aria-hidden />
            </a>;
          })}
        </nav>
      </header>

      <nav className={styles.grid} aria-label="UTD sections" role="tablist" onKeyDown={handleTabKeys}>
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
        ref={contentRef}
        data-empty={!activeTab || undefined}
        onScroll={() => rememberCurrentScroll()}
      >
        {!activeTab && (
          <div className={styles.pickPrompt}>
            <strong>Choose a UTD section</strong>
            <span>Choose one of the campus sections above.</span>
          </div>
        )}
        {activeTab && <div className={styles.contentHeading}>{activeLabel}</div>}
        {(activeTab === "gym" || visited.has("gym")) && <Activity mode={activeTab === "gym" ? "visible" : "hidden"}><div className={styles.legacyPanel}><LegacyLifeOSFourPartShell embedded section="gym" /></div></Activity>}
        {(["hours", "dining"] as const).map(tab => (activeTab === tab || visited.has(tab)) && (
          <Activity key={tab} mode={activeTab === tab ? "visible" : "hidden"}><div className={styles.legacyPanel}>
            <LegacyLifeOSFourPartShell embedded section="utd" initialPart={tab} onSelectPart={(part) => { if (isUtdTab(part)) chooseTab(part); }} />
          </div></Activity>
        ))}
      </div>
    </div>
  );
}
