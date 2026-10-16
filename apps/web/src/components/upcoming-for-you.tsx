"use client";

import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import {
  UPCOMING_PRIORITY_LABELS as PRIORITY_LABELS,
  upcomingCategoryLabel as categoryLabel,
  upcomingEventDay as eventDay,
  upcomingEventStatus as eventStatus,
  upcomingEventTime as eventTime,
  upcomingSourceLabel as sourceLabel,
} from "@/lib/planning/upcoming-calendar-presentation";
import type { UpcomingModeSharedProps } from "./upcoming-calendar-mode-types";
import { upcomingCalendarViewStyles as styles } from "@/components/lifeos-style-classes";

interface UpcomingForYouProps extends UpcomingModeSharedProps {
  filteredCount: number;
  recommendations: UtdEventCandidate[];
  nextEvents: UtdEventCandidate[];
  weekAvailabilityResolved: boolean;
  freeCount: number;
  conflictCount: number;
  onOpenAgenda(): void;
}

export function UpcomingForYou({
  filteredCount,
  recommendations,
  nextEvents,
  weekAvailabilityResolved,
  freeCount,
  conflictCount,
  calendarEvents,
  availabilityById,
  weekAvailabilityLoading,
  onSelect,
  onOpenAgenda,
}: UpcomingForYouProps) {
  return (
    <main className={styles.forYou}>
      <section className={styles.summaryStrip} aria-label="Upcoming summary">
        <div><strong>{filteredCount}</strong><span>this week</span></div>
        <div><strong>{recommendations.length}</strong><span>recommended</span></div>
        <div><strong>{weekAvailabilityResolved ? freeCount : "…"}</strong><span>fit your schedule</span></div>
        <div><strong>{weekAvailabilityResolved ? conflictCount : "…"}</strong><span>conflicts</span></div>
      </section>

      <section className={styles.recommendationSection}>
        <div className={styles.sectionHeading}>
          <div><span>Decision first</span><h2>Worth your attention</h2></div>
          <small>AI priority + engineering, career, research, honors and innovation signals</small>
        </div>
        {recommendations.length === 0 ? (
          <div className={styles.sectionEmpty}>No strongly matched events are showing under these filters.</div>
        ) : (
          <div className={styles.recommendationGrid}>
            {recommendations.map((event, index) => {
              const status = eventStatus(event, calendarEvents, availabilityById, weekAvailabilityLoading);
              return (
                <button key={event.externalId} type="button" className={styles.recommendationCard} data-priority={event.priority} onClick={() => onSelect(event)}>
                  <div className={styles.cardTopline}>
                    <span>{event.priority && event.priority !== "optional" ? PRIORITY_LABELS[event.priority] : categoryLabel(event)}</span>
                    {status && <small data-state={status.state}>{status.label}</small>}
                  </div>
                  <strong>{event.title}</strong>
                  <p>{event.priorityReason || `${categoryLabel(event)} event from ${sourceLabel(event)}. LifeOS ranked it above general campus events for this week.`}</p>
                  <div className={styles.cardMeta}>
                    <span>{eventDay(event)}</span>
                    <span>{eventTime(event)}</span>
                    {event.location && <span>{event.location}</span>}
                  </div>
                  {index === 0 && <i>Best match</i>}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className={styles.nextSection}>
        <div className={styles.sectionHeading}>
          <div><span>Chronological</span><h2>More this week</h2></div>
          <button type="button" onClick={onOpenAgenda}>Open full agenda</button>
        </div>
        {nextEvents.length === 0 ? (
          <div className={styles.sectionEmpty}>Nothing else matches these filters.</div>
        ) : (
          <div className={styles.compactList}>
            {nextEvents.map((event) => {
              const status = eventStatus(event, calendarEvents, availabilityById, weekAvailabilityLoading);
              return (
                <button key={`next-${event.externalId}`} type="button" onClick={() => onSelect(event)}>
                  <span className={styles.compactDate}>{eventDay(event)}<small>{eventTime(event)}</small></span>
                  <span className={styles.compactMain}><strong>{event.title}</strong><small>{[categoryLabel(event), event.location, sourceLabel(event)].filter(Boolean).join(" · ")}</small></span>
                  {status && <span className={styles.statusPill} data-state={status.state}>{status.label}</span>}
                </button>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
