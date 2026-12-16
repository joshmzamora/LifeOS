"use client";

import { useEventHold } from "@/components/upcoming-event-menu";
import { useEffect, useRef } from "react";
import { toDateInputValue } from "@/lib/dates/calendar";
import { useLocalDay } from "@/lib/dates/use-local-day";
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
  focusedDate: Date;
  allDayByDay: UtdEventCandidate[][];
  timedByDay: UtdEventCandidate[][];
  agendaByDay: UtdEventCandidate[][];
  desktopCalendarLayout: boolean;
  onOpenDay(index: number): void;
  onOverflow(overflow: TimedEventOverflow): void;
}

export function UpcomingWeekGrid({
  days,
  focusedDate,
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
  const hold = useEventHold();
  const weekFrameRef = useRef<HTMLElement>(null);
  const todayKey = useLocalDay();
  const focusedDayKey = toDateInputValue(focusedDate);
  const weekStartKey = days[0] ? toDateInputValue(days[0]) : "";

  // Narrow screens show only a few day columns. Land on the anchored date
  // when opening Week or changing weeks, but never override manual swipes.
  useEffect(() => {
    const frame = weekFrameRef.current;
    if (!frame) return;
    const media = window.matchMedia("(max-width: 820px)");
    let frameId: number | null = null;

    const focusAnchoredDay = () => {
      if (!media.matches) return;
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      frameId = window.requestAnimationFrame(() => {
        frameId = null;
        if (!frame.isConnected) return;
        const dayHeader = Array.from(frame.querySelectorAll<HTMLButtonElement>("button[data-calendar-date]"))
          .find((button) => button.dataset.calendarDate === focusedDayKey);
        if (!dayHeader) return;
        const railWidth = frame.firstElementChild?.getBoundingClientRect().width ?? 0;
        const left = dayHeader.getBoundingClientRect().left - frame.getBoundingClientRect().left;
        frame.scrollLeft = Math.max(0, frame.scrollLeft + left - railWidth);
      });
    };

    // Also align after a desktop-to-phone breakpoint change, not on every
    // resize (which would override deliberate horizontal swipes).
    const onViewportChange = (event: MediaQueryListEvent) => {
      if (event.matches) focusAnchoredDay();
    };
    media.addEventListener("change", onViewportChange);
    focusAnchoredDay();
    return () => {
      media.removeEventListener("change", onViewportChange);
      if (frameId !== null) window.cancelAnimationFrame(frameId);
    };
  }, [focusedDayKey, weekStartKey]);

  const hours = Array.from({ length: END_HOUR - START_HOUR }, (_, index) => START_HOUR + index);
  const hourHeight = desktopCalendarLayout ? DESKTOP_HOUR_HEIGHT : MOBILE_HOUR_HEIGHT;
  const dayHeight = (END_HOUR - START_HOUR) * hourHeight;
  const weekLayouts = timedByDay.map((events) => layoutUpcomingTimedEvents(events, desktopCalendarLayout ? 2 : 3));

  return (
    <section ref={weekFrameRef} className={styles.weekFrame} aria-label="Upcoming week calendar">
      <div className={styles.weekCorner} />
      {days.map((day, index) => {
        const isToday = toDateInputValue(day) === todayKey;
        return <button
          key={day.toISOString()}
          type="button"
          className={styles.weekDayHeader}
          data-calendar-date={toDateInputValue(day)}
          data-today={isToday}
          aria-current={isToday ? "date" : undefined}
          aria-label={`${day.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}, ${agendaByDay[index]?.length ?? 0} ${agendaByDay[index]?.length === 1 ? "event" : "events"}`}
          onClick={() => onOpenDay(index)}
          onKeyDown={(event) => {
            // Keep day navigation keyboard-friendly without opening a sheet
            // until the user explicitly activates the focused day.
            const nextIndex = event.key === "ArrowRight" ? Math.min(index + 1, days.length - 1)
              : event.key === "ArrowLeft" ? Math.max(index - 1, 0)
              : event.key === "Home" ? 0
              : event.key === "End" ? days.length - 1
              : null;
            if (nextIndex === null) return;
            event.preventDefault();
            weekFrameRef.current?.querySelectorAll<HTMLButtonElement>("button[data-calendar-date]")[nextIndex]?.focus();
          }}
        >
          <span>{day.toLocaleDateString(undefined, { weekday: "short" })}</span>
          <strong>{day.getDate()}</strong>
          <small>{agendaByDay[index]?.length ?? 0}</small>
        </button>;
      })}

      <div className={styles.allDayLabel}>all-day</div>
      {allDayByDay.map((events, index) => (
        <div className={styles.allDayCell} key={`all-day-${days[index].toISOString()}`}>
          {events.slice(0, 2).map((event) => (
            <button
              key={event.externalId}
              type="button"
              data-priority={event.priority}
              aria-label={`${event.title}, all day, ${days[index].toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}`}
              {...hold(event)}
              onClick={() => onSelect(event)}
            >{event.title}</button>
          ))}
          {events.length > 2 && <button type="button" className={styles.moreButton} aria-label={`Show ${events.length - 2} more all-day events on ${days[index].toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}`} onClick={() => onOverflow({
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
            const position = rangePosition(event.start, event.end, hourHeight, days[dayIndex]);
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
                aria-label={`${event.title}, ${eventTime(event)}, ${days[dayIndex].toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}${event.location ? `, ${event.location}` : ""}`}
                style={{ top: position.top, height: position.height, left: `calc(${lane * width}% + 3px)`, width: `calc(${width}% - 6px)` }}
                {...hold(event)}
              onClick={() => onSelect(event)}
              >
                <strong>{event.title}</strong>
                {position.height >= timeThreshold && <span>{eventTime(event)}</span>}
                {position.height >= locationThreshold && event.location && <small>{event.location}</small>}
              </button>
            );
          })}
          {overflows.map((overflow) => {
            const position = rangePosition(overflow.start, overflow.end, hourHeight, days[dayIndex]);
            const width = 100 / overflow.laneCount;
            return (
              <button
                key={`overflow-${overflow.groupId}`}
                type="button"
                className={styles.stackOverflow}
                title={`${overflow.hiddenEvents.length} more events`}
                aria-label={`Show ${overflow.hiddenEvents.length} more events on ${days[dayIndex].toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}`}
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
