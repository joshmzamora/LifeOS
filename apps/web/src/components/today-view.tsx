import type { Task } from "@lifeos/core";
import { Check, Clock3, Plus } from "lucide-react";
import { DayStrip } from "@/components/day-strip";
import { Onboarding } from "@/components/onboarding";
import {
  endOfLocalDay,
  expandEvents,
  formatTime,
  isSameLocalDay,
  startOfLocalDay,
  type EventOccurrence,
} from "@/lib/dates/calendar";
import type { LifeOSSnapshot } from "@lifeos/core";

interface TodayViewProps {
  data: LifeOSSnapshot;
  selectedDate: Date;
  onSelectDate(date: Date): void;
  onAdd(): void;
  onToggleTask(id: string): void;
}

function statusLabel(occurrence: EventOccurrence, selectedDate: Date): string {
  if (!isSameLocalDay(selectedDate, new Date())) return "First up";
  const now = new Date();
  if (occurrence.start <= now && occurrence.end > now) return "Now";
  if (occurrence.start > now) return "Next";
  return "Earlier";
}

export function TodayView({
  data,
  selectedDate,
  onSelectDate,
  onAdd,
  onToggleTask,
}: TodayViewProps) {
  const occurrences = expandEvents(
    data.events,
    startOfLocalDay(selectedDate),
    endOfLocalDay(selectedDate),
  );
  const now = new Date();
  const focusOccurrence = isSameLocalDay(selectedDate, now)
    ? occurrences.find((item) => item.end > now)
    : occurrences[0];
  const dueTasks = data.tasks.filter(
    (task) => task.due && isSameLocalDay(new Date(task.due), selectedDate),
  );
  const isCompletelyEmpty = data.events.length === 0 && data.tasks.length === 0;

  return (
    <div className="view today-view">
      <header className="view-header">
        <div>
          <p className="eyebrow">
            {isSameLocalDay(selectedDate, now) ? "Today" : selectedDate.toLocaleDateString("en", { weekday: "long" })}
          </p>
          <h1>{selectedDate.toLocaleDateString("en", { month: "long", day: "numeric" })}</h1>
        </div>
        <button className="add-button" type="button" onClick={onAdd}>
          <Plus aria-hidden="true" size={18} />
          <span>Add</span>
        </button>
      </header>

      <DayStrip selectedDate={selectedDate} onSelect={onSelectDate} />

      {isCompletelyEmpty ? (
        <Onboarding onManualEntry={onAdd} />
      ) : (
        <>
          <section className="focus-strip" aria-label="Current or next scheduled item">
            <div className="focus-time">
              <Clock3 aria-hidden="true" size={18} />
              <span>{focusOccurrence ? statusLabel(focusOccurrence, selectedDate) : "Open"}</span>
            </div>
            {focusOccurrence ? (
              <div className="focus-copy">
                <h2>{focusOccurrence.title}</h2>
                <p>
                  {formatTime(focusOccurrence.start)} to {formatTime(focusOccurrence.end)}
                  <span aria-hidden="true"> · </span>
                  <span>{focusOccurrence.category}</span>
                </p>
              </div>
            ) : (
              <div className="focus-copy">
                <h2>No scheduled blocks</h2>
                <p>This day is yours to shape.</p>
              </div>
            )}
          </section>

          <section className="timeline-section" aria-labelledby="timeline-title">
            <div className="section-heading">
              <h2 id="timeline-title">Timeline</h2>
              <span>{occurrences.length} scheduled</span>
            </div>
            {occurrences.length > 0 ? (
              <ol className="timeline">
                {occurrences.map((occurrence) => (
                  <li key={occurrence.occurrenceId} className="timeline-item">
                    <time dateTime={occurrence.start.toISOString()}>{formatTime(occurrence.start)}</time>
                    <div className="timeline-marker" data-type={occurrence.schedulingType} />
                    <div className="timeline-content">
                      <div>
                        <h3>{occurrence.title}</h3>
                        <p>
                          {formatTime(occurrence.end)} · {occurrence.category}
                          {occurrence.recurrence ? " · Weekly" : ""}
                        </p>
                      </div>
                      <span className="type-label" data-type={occurrence.schedulingType}>
                        {occurrence.schedulingType}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="empty-line">
                <span />
                <p>No events on this day.</p>
              </div>
            )}
          </section>

          {dueTasks.length > 0 && (
            <TaskList tasks={dueTasks} onToggleTask={onToggleTask} />
          )}
        </>
      )}
    </div>
  );
}

function TaskList({ tasks, onToggleTask }: { tasks: Task[]; onToggleTask(id: string): void }) {
  return (
    <section className="task-section" aria-labelledby="due-today-title">
      <div className="section-heading">
        <h2 id="due-today-title">Due today</h2>
        <span>{tasks.filter((task) => !task.completed).length} open</span>
      </div>
      <ul className="task-list">
        {tasks.map((task) => (
          <li key={task.id} data-completed={task.completed}>
            <button
              className="task-check"
              type="button"
              onClick={() => onToggleTask(task.id)}
              aria-label={`${task.completed ? "Mark incomplete" : "Complete"}: ${task.title}`}
            >
              {task.completed && <Check aria-hidden="true" size={14} strokeWidth={3} />}
            </button>
            <div>
              <strong>{task.title}</strong>
              <small>
                {task.priority} priority
                {task.estimatedMinutes ? ` · ${task.estimatedMinutes} min` : ""}
              </small>
            </div>
            <span className="type-dot" data-type={task.schedulingType} aria-label={task.schedulingType} />
          </li>
        ))}
      </ul>
    </section>
  );
}
