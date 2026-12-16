"use client";

import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { Clock3, GraduationCap, MapPin } from "lucide-react";
import { useState } from "react";
import {
  studentEventReason,
  upcomingCategoryLabel as categoryLabel,
  upcomingEventDay as eventDay,
  upcomingEventStatus as eventStatus,
  upcomingEventTime as eventTime,
  upcomingSourceLabel as sourceLabel,
} from "@/lib/planning/upcoming-calendar-presentation";
import type { UpcomingModeSharedProps } from "./upcoming-calendar-mode-types";
import { useEventHold } from "@/components/upcoming-event-menu";
import { UpcomingOngoing } from "./upcoming-ongoing";
import { upcomingCalendarViewStyles as styles } from "@/components/lifeos-style-classes";

interface UpcomingForYouProps extends UpcomingModeSharedProps {
  recommendations: UtdEventCandidate[];
  studentsOnly: boolean;
  onToggleStudents(): void;
  nextEvents: UtdEventCandidate[];
  nextTimedId?: string;
  ongoing: UtdEventCandidate[];
  weekAvailabilityResolved: boolean;
  weekAvailabilityError: boolean;
  freeCount: number;
  conflictCount: number;
  onOpenAgenda(): void;
}

export function UpcomingForYou({
  recommendations,
  studentsOnly,
  onToggleStudents,
  nextEvents,
  nextTimedId,
  ongoing,
  weekAvailabilityResolved,
  weekAvailabilityError,
  freeCount,
  conflictCount,
  calendarEvents,
  availabilityById,
  weekAvailabilityLoading,
  onSelect,
  onOpenAgenda,
}: UpcomingForYouProps) {
  const hold = useEventHold();
  const [showAllRecommendations, setShowAllRecommendations] = useState(false);

  return (
    <div className={styles.forYou}>
      <section className={styles.summaryStrip} aria-label="Upcoming schedule fit">
        {weekAvailabilityResolved ? (
          <>
            <span><strong>{freeCount}</strong> fit your schedule</span>
            <span><strong>{conflictCount}</strong> conflicts</span>
          </>
        ) : weekAvailabilityError ? (
          <span>Schedule fit unavailable</span>
        ) : <span role="status">Checking schedule fit…</span>}
      </section>

      <section className={styles.recommendationSection}>
        <div className={styles.sectionHeading}>
          <div><h2>Recommended</h2></div>
          <button className="student-picks" type="button" aria-pressed={studentsOnly} onClick={onToggleStudents}>
            <GraduationCap size={16} aria-hidden /> Student picks
          </button>
        </div>
        {recommendations.length === 0 ? (
          <div className={styles.sectionEmpty}>No strongly matched events are showing under these filters.</div>
        ) : (
          <div className={styles.recommendationGrid} data-mobile-expanded={showAllRecommendations} data-desktop-expanded={showAllRecommendations}>
            {recommendations.map((event) => {
              const status = eventStatus(event, calendarEvents, availabilityById, weekAvailabilityLoading);
              return (
                <button key={event.externalId} type="button" className={styles.recommendationCard} data-priority={event.priority} data-next={event.externalId === nextTimedId || undefined} {...hold(event)} onClick={() => onSelect(event)}>
                  <time className="upcoming-date-tile" dateTime={event.start} aria-label={eventDay(event)}>
                    <span>{new Date(event.start).toLocaleDateString(undefined, { month: "short" })}</span>
                    <b>{new Date(event.start).getDate()}</b>
                  </time>
                  <div className="upcoming-event-heading">
                    <div className={styles.cardTopline}>
                      <span>{studentsOnly ? studentEventReason(event) : event.externalId === nextTimedId ? "Next up" : new Date(event.start).toLocaleDateString(undefined, { weekday: "long" })}</span>
                      {status && <small data-state={status.state}>{status.label}</small>}
                    </div>
                    <strong>{event.title}</strong>
                    <div className={styles.cardMeta}>
                      <span><Clock3 aria-hidden="true" size={13} />{eventTime(event)}</span>
                      {event.location && <span><MapPin aria-hidden="true" size={13} />{event.location}</span>}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
        {recommendations.length > 3 && (
          <button className="upcoming-mobile-show-more" type="button" aria-expanded={showAllRecommendations} onClick={() => setShowAllRecommendations(value => !value)}>
            {showAllRecommendations ? "Show fewer" : `Show ${recommendations.length - 3} more ${recommendations.length === 4 ? "recommendation" : "recommendations"}`}
          </button>
        )}
        {recommendations.length > 4 && (
          <button className="upcoming-desktop-show-more" type="button" aria-expanded={showAllRecommendations} onClick={() => setShowAllRecommendations(value => !value)}>
            {showAllRecommendations ? "Show fewer" : `Show ${recommendations.length - 4} more ${recommendations.length === 5 ? "recommendation" : "recommendations"}`}
          </button>
        )}
      </section>

      <section className={styles.nextSection}>
        <div className={styles.sectionHeading}>
          <div><h2>More this week</h2></div>
          <button type="button" onClick={onOpenAgenda}>All events</button>
        </div>
        {nextEvents.length === 0 ? (
          <div className={styles.sectionEmpty}>Nothing else matches these filters.</div>
        ) : (
          <div className={styles.compactList}>
            {nextEvents.map((event) => {
              const status = eventStatus(event, calendarEvents, availabilityById, weekAvailabilityLoading);
              return (
                <button key={`next-${event.externalId}`} type="button" {...hold(event)} onClick={() => onSelect(event)}>
                  <span className={styles.compactDate}>{eventDay(event)}<small>{eventTime(event)}</small></span>
                  <span className={styles.compactMain}>{event.externalId === nextTimedId && <b className="calendar-time-label">Next up</b>}<strong>{event.title}</strong><small>{[categoryLabel(event), event.location, sourceLabel(event)].filter(Boolean).join(" · ")}</small></span>
                  {status && <span className={styles.statusPill} data-state={status.state}>{status.label}</span>}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <UpcomingOngoing events={ongoing} onSelect={onSelect} />
    </div>
  );
}
