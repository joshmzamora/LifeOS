import type { Event } from "@lifeos/core";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  addDays,
  expandEvents,
  formatTime,
  getWeekDays,
  isSameLocalDay,
  minutesScheduled,
} from "@/lib/dates/calendar";

interface WeekViewProps {
  events: Event[];
  anchorDate: Date;
  onChangeAnchor(date: Date): void;
  onSelectDate(date: Date): void;
}

export function WeekView({ events, anchorDate, onChangeAnchor, onSelectDate }: WeekViewProps) {
  const days = getWeekDays(anchorDate);
  const weekEnd = addDays(days[6], 1);
  const occurrences = expandEvents(events, days[0], weekEnd);
  const today = new Date();

  return (
    <div className="view week-view">
      <header className="view-header week-header">
        <div>
          <p className="eyebrow">Seven day overview</p>
          <h1>
            {days[0].toLocaleDateString("en", { month: "short", day: "numeric" })}
            <span> to </span>
            {days[6].toLocaleDateString("en", { month: "short", day: "numeric" })}
          </h1>
        </div>
        <div className="week-controls">
          <button type="button" onClick={() => onChangeAnchor(addDays(anchorDate, -7))} aria-label="Previous week">
            <ChevronLeft aria-hidden="true" size={20} />
          </button>
          <button className="today-jump" type="button" onClick={() => onChangeAnchor(new Date())}>
            Today
          </button>
          <button type="button" onClick={() => onChangeAnchor(addDays(anchorDate, 7))} aria-label="Next week">
            <ChevronRight aria-hidden="true" size={20} />
          </button>
        </div>
      </header>

      <div className="week-legend" aria-label="Scheduling types">
        <span><i data-type="fixed" />Fixed</span>
        <span><i data-type="flexible" />Flexible</span>
        <span><i data-type="optional" />Optional</span>
      </div>

      <section className="week-board" aria-label="Week schedule">
        {days.map((day) => {
          const dayOccurrences = occurrences.filter((item) => isSameLocalDay(item.start, day));
          const openHours = Math.max(0, 15 - minutesScheduled(dayOccurrences) / 60);
          return (
            <article className="week-day" data-today={isSameLocalDay(day, today)} key={day.toISOString()}>
              <button className="week-day-heading" type="button" onClick={() => onSelectDate(day)}>
                <span>{day.toLocaleDateString("en", { weekday: "short" })}</span>
                <strong>{day.getDate()}</strong>
                <small>{openHours.toFixed(openHours % 1 === 0 ? 0 : 1)}h open</small>
              </button>
              <div className="week-day-items">
                {dayOccurrences.length > 0 ? (
                  dayOccurrences.map((item) => (
                    <button
                      className="week-event"
                      data-type={item.schedulingType}
                      key={item.occurrenceId}
                      type="button"
                      onClick={() => onSelectDate(day)}
                    >
                      <time>{formatTime(item.start)}</time>
                      <span>{item.title}</span>
                    </button>
                  ))
                ) : (
                  <p className="week-empty">Open day</p>
                )}
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
