"use client";

import { CalendarClock, Clock3, Dumbbell, ListChecks, UtensilsCrossed } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import { TrackerDashboardV2 } from "@/components/tracker-dashboard-v2";
import { UpcomingView } from "@/components/upcoming-view";
import {
  LifeOSFourPartShell as LegacyLifeOSFourPartShell,
  type LifeOSPart as LegacyLifeOSPart,
} from "./lifeos-four-part-shell-legacy";
import styles from "./utd-five-tab-hub.module.css";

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
  if (props.section !== "utd") return <LegacyLifeOSFourPartShell {...props} />;
  return <UtdFiveTabHub />;
}

function UtdFiveTabHub() {
  const store = useLifeOSStore();
  const [activeTab, setActiveTab] = useState<UtdTab | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 780px)").matches;
    if (mobile) {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
      setActiveTab(null);
      return;
    }
    const hash = window.location.hash.slice(1);
    setActiveTab(isUtdTab(hash) ? hash : "tracker");
  }, []);

  const activeLabel = useMemo(
    () => UTD_TABS.find((tab) => tab.id === activeTab)?.label,
    [activeTab],
  );

  function chooseTab(tab: UtdTab) {
    window.history.replaceState(null, "", `#${tab}`);
    setActiveTab(tab);
    window.requestAnimationFrame(() => {
      if (window.matchMedia("(max-width: 780px)").matches) {
        contentRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }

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

  return (
    <div className={styles.hub}>
      <header className={styles.header}>
        <span>UT Dallas</span>
        <h1>UTD</h1>
        <p>Pick what you need.</p>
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
              <Icon size={24} strokeWidth={1.9} aria-hidden />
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
        {activeTab === "tracker" && <TrackerDashboardV2 embedded showStudyPanel={false} />}
        {activeTab === "gym" && <div className={styles.legacyPanel}><LegacyLifeOSFourPartShell embedded section="gym" /></div>}
        {(activeTab === "hours" || activeTab === "dining") && (
          <div className={styles.legacyPanel} key={activeTab}>
            <LegacyLifeOSFourPartShell embedded section="utd" />
          </div>
        )}
        {activeTab === "upcoming" && (
          <UpcomingView calendarEvents={store.data.events} onAddEvent={addUpcomingEvent} />
        )}
      </div>
    </div>
  );
}
