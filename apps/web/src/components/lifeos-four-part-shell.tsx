"use client";

import dynamic from "next/dynamic";
import { CalendarClock, Clock3, Dumbbell, ListChecks, UtensilsCrossed } from "lucide-react";
import { Activity, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType } from "react";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import type { LifeOSPart as LegacyLifeOSPart } from "./lifeos-four-part-shell-legacy";
import styles from "./utd-five-tab-hub.module.css";

const TrackerDashboardV2 = dynamic(() => import("@/components/tracker-dashboard-v2").then((module) => module.TrackerDashboardV2));
const UpcomingView = dynamic(() => import("@/components/upcoming-view").then((module) => module.UpcomingView));
const RoommatesView = dynamic(() => import("@/components/roommates-view").then((module) => module.RoommatesView));
const LegacyLifeOSFourPartShell = dynamic(() => import("./lifeos-four-part-shell-legacy").then((module) => module.LifeOSFourPartShell));

export type LifeOSPart = LegacyLifeOSPart | "upcoming";

type UtdTab = "tracker" | "gym" | "hours" | "dining" | "upcoming";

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
  { id: "tracker", label: "Tracker", detail: "Daily rhythm", icon: ListChecks },
  { id: "gym", label: "Gym", detail: "RCW workouts", icon: Dumbbell },
  { id: "hours", label: "Hours", detail: "What is open", icon: Clock3 },
  { id: "dining", label: "Dining", detail: "DHW menu", icon: UtensilsCrossed },
  { id: "upcoming", label: "Upcoming", detail: "UTD events", icon: CalendarClock },
];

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

function UtdUpcomingPanel() {
  const store = useLifeOSStore();

  async function addUpcomingEvent(event: UtdEventCandidate): Promise<void> {
    const proposal = await store.proposeEvent({
      title: event.title,
      start: event.start,
      end: event.end,
      category: "UT Dallas",
      schedulingType: "fixed",
      notes: [
        event.location ? `Location: ${event.location}` : "",
        event.description?.slice(0, 1_800) ?? "",
        `UTD event ID: ${event.externalId}`,
        `Official source: ${event.url}`,
      ].filter(Boolean).join("\n\n"),
    });
    if (proposal.status !== "ready_for_review") {
      throw new Error(proposal.clarifications[0]?.question ?? "LifeOS needs one more detail before adding that event.");
    }
    await store.applyLifeChangeProposal(proposal.id);
  }

  return <UpcomingView calendarEvents={store.data.events} onAddEvent={addUpcomingEvent} />;
}

function UtdFiveTabHub() {
  const [activeTab, setActiveTab] = useState<UtdTab>("hours");
  const contentRef = useRef<HTMLDivElement>(null);
  const [visited, setVisited] = useState<Set<UtdTab>>(new Set());

  useLayoutEffect(() => {
    const restore = () => {
      let saved = "hours";
      try { saved = sessionStorage.getItem("lifeos.utd-tab.v1") ?? saved; } catch {}
      const hash = location.hash.slice(1);
      setActiveTab(isUtdTab(hash) ? hash : isUtdTab(saved) ? saved : "hours");
    };
    restore();
    window.addEventListener("popstate", restore);
    window.addEventListener("lifeos:utd-route", restore);
    return () => { window.removeEventListener("popstate", restore); window.removeEventListener("lifeos:utd-route", restore); };
  }, []);

  useLayoutEffect(() => {
    try { sessionStorage.setItem("lifeos.utd-tab.v1", activeTab); } catch {}
  }, [activeTab]);

  useEffect(() => {
    setVisited((current) => current.has(activeTab) ? current : new Set([...current, activeTab]));
  }, [activeTab]);

  const activeLabel = useMemo(
    () => UTD_TABS.find((tab) => tab.id === activeTab)?.label,
    [activeTab],
  );

  function chooseTab(tab: UtdTab) {
    if (tab === activeTab) return;
    window.history.pushState({ ...window.history.state }, "", `#${tab}`);
    setActiveTab(tab);
  }

  return (
    <div className={styles.hub}>
      <header className={styles.header}>
        <span>UT Dallas</span>
        <h1>UTD</h1>
        <p>Campus, at a glance.</p>
      </header>

      <nav className={styles.grid} aria-label="UTD sections">
        {UTD_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              className={styles.card}
              data-active={active || undefined}
              aria-current={active ? "page" : undefined}
              onClick={() => chooseTab(tab.id)}
            >
              <Icon size={18} strokeWidth={1.9} aria-hidden />
              <span><strong>{tab.label}</strong><small>{tab.detail}</small></span>
            </button>
          );
        })}
      </nav>

      <div className={styles.content} ref={contentRef} data-empty={!activeTab || undefined}>
        {!activeTab && (
          <div className={styles.pickPrompt}>
            <strong>Choose a UTD section</strong>
            <span>Tap one of the five boxes above.</span>
          </div>
        )}
        {activeTab && <div className={styles.contentHeading}>{activeLabel}</div>}
        {(activeTab === "tracker" || visited.has("tracker")) && <Activity mode={activeTab === "tracker" ? "visible" : "hidden"}><TrackerDashboardV2 embedded showStudyPanel={false} /></Activity>}
        {(activeTab === "gym" || visited.has("gym")) && <Activity mode={activeTab === "gym" ? "visible" : "hidden"}><div className={styles.legacyPanel}><LegacyLifeOSFourPartShell embedded section="gym" /></div></Activity>}
        {(["hours", "dining"] as const).map(tab => (activeTab === tab || visited.has(tab)) && (
          <Activity key={tab} mode={activeTab === tab ? "visible" : "hidden"}><div className={styles.legacyPanel}>
            <LegacyLifeOSFourPartShell embedded section="utd" initialPart={tab} onSelectPart={(part) => chooseTab(part)} />
          </div></Activity>
        ))}
        {(activeTab === "upcoming" || visited.has("upcoming")) && (
          <Activity mode={activeTab === "upcoming" ? "visible" : "hidden"}>
            <UtdUpcomingPanel />
          </Activity>
        )}
      </div>
    </div>
  );
}
