"use client";

import { useState } from "react";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import {
  upcomingCategoryLabel as categoryLabel,
  upcomingEventDay as eventDay,
} from "@/lib/planning/upcoming-calendar-presentation";
import { useEventHold } from "@/components/upcoming-event-menu";
import { upcomingCalendarViewStyles as styles } from "@/components/lifeos-style-classes";

const COLLAPSED_COUNT = 3;

interface UpcomingOngoingProps {
  events: UtdEventCandidate[];
  onSelect(event: UtdEventCandidate): void;
}

/**
 * Term-long spans (see isOngoingUpcomingEvent) listed by end date, apart from
 * the dated week, so they never read as a meeting at their first start time.
 */
export function UpcomingOngoing({ events, onSelect }: UpcomingOngoingProps) {
  const [expanded, setExpanded] = useState(false);
  const hold = useEventHold();
  if (events.length === 0) return null;
  const visible = expanded ? events : events.slice(0, COLLAPSED_COUNT);

  return (
    <section className={styles.ongoingSection} aria-label="Ongoing events">
      <div className={styles.sectionHeading}>
        <div><h2>Ongoing</h2><small>Running all week · check the official page for times</small></div>
      </div>
      <div className={styles.compactList}>
        {visible.map((event) => (
          <button key={`ongoing-${event.externalId}`} type="button" {...hold(event)} onClick={() => onSelect(event)}>
            <span className={styles.compactDate}>{eventDay(event)}</span>
            <span className={styles.compactMain}><strong>{event.title}</strong><small>{[categoryLabel(event), event.location].filter(Boolean).join(" · ")}</small></span>
          </button>
        ))}
      </div>
      {events.length > COLLAPSED_COUNT && (
        <button type="button" className={styles.ongoingToggle} aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
          {expanded ? "Show fewer" : `Show all ${events.length} ongoing`}
        </button>
      )}
    </section>
  );
}
