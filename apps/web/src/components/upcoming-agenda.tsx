"use client";

import { MapPin } from "lucide-react";
import { toDateInputValue } from "@/lib/dates/calendar";
import { useLocalDay } from "@/lib/dates/use-local-day";
import { useEventHold } from "@/components/upcoming-event-menu";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import {
  UPCOMING_PRIORITY_LABELS as PRIORITY_LABELS,
  upcomingCategoryLabel as categoryLabel,
  upcomingEventStatus as eventStatus,
  upcomingEventTime as eventTime,
  upcomingSourceLabel as sourceLabel,
} from "@/lib/planning/upcoming-calendar-presentation";
import type { UpcomingModeSharedProps } from "./upcoming-calendar-mode-types";
import { UpcomingOngoing } from "./upcoming-ongoing";
import { upcomingCalendarViewStyles as styles } from "@/components/lifeos-style-classes";

interface UpcomingAgendaProps extends UpcomingModeSharedProps {
  days: Date[];
  agendaByDay: UtdEventCandidate[][];
  ongoing: UtdEventCandidate[];
}

export function UpcomingAgenda({
  days,
  agendaByDay,
  ongoing,
  calendarEvents,
  availabilityById,
  weekAvailabilityLoading,
  onSelect,
}: UpcomingAgendaProps) {
  const todayKey = useLocalDay();
  const hold = useEventHold();
  return (
    <section className={styles.agenda} aria-label="Upcoming agenda">
      {agendaByDay.map((events, index) => events.length > 0 ? (
        <section className={styles.agendaDay} key={days[index].toISOString()}>
          <header data-today={toDateInputValue(days[index]) === todayKey}>
            <div><strong>{days[index].toLocaleDateString(undefined, { weekday: "long" })}</strong><span>{days[index].toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span></div>
            <small>{events.length} {events.length === 1 ? "event" : "events"}</small>
          </header>
          <div>
            {events.map((event) => {
              const status = eventStatus(event, calendarEvents, availabilityById, weekAvailabilityLoading);
              return (
                <button key={event.externalId} type="button" className={styles.agendaRow} data-priority={event.priority} {...hold(event)} onClick={() => onSelect(event)}>
                  <span className={styles.agendaTime}>{eventTime(event)}</span>
                  <span className={styles.agendaMain}><strong>{event.title}</strong><small>{event.location ? <><MapPin size={12} aria-hidden="true" /> {event.location}</> : categoryLabel(event) || sourceLabel(event)}</small></span>
                  <span className={styles.agendaAside}>
                    {event.priority && (event.priority === "must_attend" || event.priority === "high_value") && <span className={styles.priorityPill} data-priority={event.priority}>{PRIORITY_LABELS[event.priority]}</span>}
                    {status && <span className={styles.statusPill} data-state={status.state}>{status.label}</span>}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null)}
      <UpcomingOngoing events={ongoing} onSelect={onSelect} />
    </section>
  );
}
