"use client";

import type { Event as LifeOSEvent } from "@lifeos/core";
import { isSameLocalDay } from "@/lib/dates/calendar";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import type { CalendarAvailability } from "@/lib/planning/calendar-availability";
import {
  layoutUpcomingTimedEvents,
  type TimedEventOverflow,
} from "@/lib/planning/upcoming-calendar-layout";
import {
  UPCOMING_DESKTOP_HOUR_HEIGHT as DESKTOP_HOUR_HEIGHT,
  UPCOMING_END_HOUR as END_HOUR,
  UPCOMING_MOBILE_HOUR_HEIGHT as MOBILE_HOUR_HEIGHT,
  UPCOMING_PRIORITY_LABELS as PRIORITY_LABELS,
  UPCOMING_START_HOUR as START_HOUR,
  upcomingCategoryLabel as categoryLabel,
  upcomingEventDay as eventDay,
  upcomingEventStatus as eventStatus,
  upcomingEventTime as eventTime,
  upcomingRangePosition as rangePosition,
  upcomingSourceLabel as sourceLabel,
} from "@/lib/planning/upcoming-calendar-presentation";
import styles from "./upcoming-calendar-view.module.css";

interface SharedModeProps {
  calendarEvents: LifeOSEvent[];
  availabilityById: Record<string, CalendarAvailability>;
  weekAvailabilityLoading: boolean;
  onSelect(event: UtdEventCandidate): void;
}

interface UpcomingForYouProps extends SharedModeProps {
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

interface UpcomingWeekGridProps extends SharedModeProps {
  days: Date[];
  allDayByDay: UtdEventCandidate[][];
  timedByDay: UtdEventCandidate[][];
  agendaByDay: UtdEventCandidate[][];
  desktopCalendarLayout: boolean;
  onOpenDay(index: number): void;
  onOverflow(overflow: TimedEventOverflow): void;
}

export function UpcomingWeekGrid({
  days,
  allDayByDay,
  timedByDay,
  agendaByDay,
  calendarEvents,
  availabilityById,
  weekAvailabilityLoading,
  desktopCalendarLayout,
  onSelect,
  onOpenDay,
  onOverflow,
}: UpcomingWeekGridProps) {
  const hours = Array.from({ length: END_HOUR - START_HOUR }, (_, index) => START_HOUR + index);
  const hourHeight = desktopCalendarLayout ? DESKTOP_HOUR_HEIGHT : MOBILE_HOUR_HEIGHT;
  const dayHeight = (END_HOUR - START_HOUR) * hourHeight;
  const weekLayouts = timedByDay.map((events) => layoutUpcomingTimedEvents(events, desktopCalendarLayout ? 2 : 3));

  return (
    <section className={styles.weekFrame} aria-label="Upcoming week calendar">
      <div className={styles.weekCorner} />
      {days.map((day, index) => (
        <button key={day.toISOString()} type="button" className={styles.weekDayHeader} data-today={isSameLocalDay(day, new Date())} onClick={() => onOpenDay(index)}>
          <span>{day.toLocaleDateString(undefined, { weekday: "short" })}</span>
          <strong>{day.getDate()}</strong>
          <small>{agendaByDay[index]?.length ?? 0}</small>
        </button>
      ))}

      <div className={styles.allDayLabel}>all-day</div>
      {allDayByDay.map((events, index) => (
        <div className={styles.allDayCell} key={`all-day-${days[index].toISOString()}`}>
          {events.slice(0, 2).map((event) => (
            <button key={event.externalId} type="button" data-priority={event.priority} onClick={() => onSelect(event)}>{event.title}</button>
          ))}
          {events.length > 2 && <button type="button" className={styles.moreButton} onClick={() => onOverflow({
            groupId: `all-day-${days[index].toISOString()}`,
            start: events[2].start,
            end: events.at(-1)?.end ?? events[2].end,
            lane: 0,
            laneCount: 1,
            hiddenEvents: events.slice(2),
          })}>+{events.length - 2} more</button>}
        </div>
      ))}

      <div className={styles.timeRail} style={{ height: dayHeight }}>
        {hours.map((hour) => <span key={hour} style={{ top: (hour - START_HOUR) * hourHeight }}>{new Date(2000, 0, 1, hour).toLocaleTimeString(undefined, { hour: "numeric" }).replace(" ", "")}</span>)}
      </div>

      {weekLayouts.map(({ layouts, overflows }, dayIndex) => (
        <div className={styles.dayColumn} key={`column-${days[dayIndex].toISOString()}`} style={{ height: dayHeight }}>
          {hours.map((hour) => <i key={hour} style={{ top: (hour - START_HOUR) * hourHeight }} />)}
          {layouts.map(({ event, lane, laneCount }) => {
            const position = rangePosition(event.start, event.end, hourHeight);
            const width = 100 / laneCount;
            const status = eventStatus(event, calendarEvents, availabilityById, weekAvailabilityLoading);
            const timeThreshold = desktopCalendarLayout ? 32 : 38;
            const locationThreshold = desktopCalendarLayout ? 52 : 58;
            return (
              <button
                key={event.externalId}
                type="button"
                className={styles.weekEvent}
                data-priority={event.priority}
                data-status={status?.state}
                title={`${event.title} · ${eventTime(event)}${event.location ? ` · ${event.location}` : ""}`}
                style={{ top: position.top, height: position.height, left: `calc(${lane * width}% + 3px)`, width: `calc(${width}% - 6px)` }}
                onClick={() => onSelect(event)}
              >
                <strong>{event.title}</strong>
                {position.height >= timeThreshold && <span>{eventTime(event)}</span>}
                {position.height >= locationThreshold && event.location && <small>{event.location}</small>}
              </button>
            );
          })}
          {overflows.map((overflow) => {
            const position = rangePosition(overflow.start, overflow.end, hourHeight);
            const width = 100 / overflow.laneCount;
            return (
              <button
                key={`overflow-${overflow.groupId}`}
                type="button"
                className={styles.stackOverflow}
                title={`${overflow.hiddenEvents.length} more events`}
                style={{ top: position.top + 2, left: `calc(${overflow.lane * width}% + 3px)`, width: `calc(${width}% - 6px)` }}
                onClick={() => onOverflow(overflow)}
              >+{overflow.hiddenEvents.length}</button>
            );
          })}
        </div>
      ))}
    </section>
  );
}

interface UpcomingAgendaProps extends SharedModeProps {
  days: Date[];
  agendaByDay: UtdEventCandidate[][];
}

export function UpcomingAgenda({
  days,
  agendaByDay,
  calendarEvents,
  availabilityById,
  weekAvailabilityLoading,
  onSelect,
}: UpcomingAgendaProps) {
  return (
    <section className={styles.agenda} aria-label="Upcoming agenda">
      {agendaByDay.map((events, index) => events.length > 0 ? (
        <section className={styles.agendaDay} key={days[index].toISOString()}>
          <header data-today={isSameLocalDay(days[index], new Date())}>
            <div><strong>{days[index].toLocaleDateString(undefined, { weekday: "long" })}</strong><span>{days[index].toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span></div>
            <small>{events.length} {events.length === 1 ? "event" : "events"}</small>
          </header>
          <div>
            {events.map((event) => {
              const status = eventStatus(event, calendarEvents, availabilityById, weekAvailabilityLoading);
              return (
                <button key={event.externalId} type="button" className={styles.agendaRow} data-priority={event.priority} onClick={() => onSelect(event)}>
                  <span className={styles.agendaTime}>{eventTime(event)}</span>
                  <span className={styles.agendaMain}><strong>{event.title}</strong><small>{[categoryLabel(event), event.location, sourceLabel(event)].filter(Boolean).join(" · ")}</small></span>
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
    </section>
  );
}
