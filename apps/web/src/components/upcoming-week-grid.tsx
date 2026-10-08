"use client";

import { isSameLocalDay } from "@/lib/dates/calendar";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import {
  layoutUpcomingTimedEvents,
  type TimedEventOverflow,
} from "@/lib/planning/upcoming-calendar-layout";
import {
  UPCOMING_DESKTOP_HOUR_HEIGHT as DESKTOP_HOUR_HEIGHT,
  UPCOMING_END_HOUR as END_HOUR,
  UPCOMING_MOBILE_HOUR_HEIGHT as MOBILE_HOUR_HEIGHT,
  UPCOMING_START_HOUR as START_HOUR,
  upcomingEventStatus as eventStatus,
  upcomingEventTime as eventTime,
  upcomingRangePosition as rangePosition,
} from "@/lib/planning/upcoming-calendar-presentation";
import type { UpcomingModeSharedProps } from "./upcoming-calendar-mode-types";
import { upcomingCalendarViewStyles as styles } from "@/components/lifeos-style-classes";

interface UpcomingWeekGridProps extends UpcomingModeSharedProps {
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
