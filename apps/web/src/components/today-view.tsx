import type { LifeOSSnapshot, SchedulingType, Task } from "@lifeos/core";
import type { SchedulePlan } from "@lifeos/scheduler";
import { Check, Clock3, Plus } from "lucide-react";
import { DayStrip } from "@/components/day-strip";
import { Onboarding } from "@/components/onboarding";
import {
  endOfLocalDay,
  expandEvents,
  formatTime,
  isSameLocalDay,
  startOfLocalDay,
} from "@/lib/dates/calendar";

interface TodayViewProps {
  data: LifeOSSnapshot;
  selectedDate: Date;
  plan: SchedulePlan | null;
  planning: boolean;
  planError: string | null;
  onSelectDate(date: Date): void;
  onAdd(): void;
  onToggleTask(id: string): void;
}

interface AgendaItem {
  id: string;
  title: string;
  start: Date;
  end: Date;
  schedulingType: SchedulingType;
  kind: "event" | "task" | "routine";
  detail: string;
}

function statusLabel(item: AgendaItem, selectedDate: Date): string {
  if (!isSameLocalDay(selectedDate, new Date())) return "First up";
  const now = new Date();
  if (item.start <= now && item.end > now) return "Now";
  if (item.start > now) return "Next";
  return "Earlier";
}

export function TodayView({
  data,
  selectedDate,
  plan,
  planning,
  planError,
  onSelectDate,
  onAdd,
  onToggleTask,
}: TodayViewProps) {
  const occurrences = expandEvents(
    data.events,
    startOfLocalDay(selectedDate),
    endOfLocalDay(selectedDate),
  );
  const eventItems: AgendaItem[] = occurrences.map((occurrence) => ({
    id: occurrence.occurrenceId,
    title: occurrence.title,
    start: occurrence.start,
    end: occurrence.end,
    schedulingType: occurrence.schedulingType,
    kind: "event",
    detail: `${occurrence.category}${occurrence.recurrence ? " · Weekly" : ""}`,
  }));
  const plannedItems: AgendaItem[] = (plan?.blocks ?? []).flatMap((block) => {
    const entity = block.entityType === "task"
      ? data.tasks.find((task) => task.id === block.entityId)
      : data.routines.find((routine) => routine.id === block.entityId);
    if (!entity) return [];
    return [{
      id: block.id,
      title: entity.title,
      start: new Date(block.start),
      end: new Date(block.end),
      schedulingType: entity.schedulingType,
      kind: block.entityType,
      detail: block.reason,
    }];
  });
  const agenda = [...eventItems, ...plannedItems].sort(
    (first, second) => first.start.getTime() - second.start.getTime() || first.id.localeCompare(second.id),
  );
  const now = new Date();
  const focusItem = isSameLocalDay(selectedDate, now)
    ? agenda.find((item) => item.end > now)
    : agenda[0];
  const dueTasks = data.tasks.filter(
    (task) => task.due && isSameLocalDay(new Date(task.due), selectedDate),
  );
  const isCompletelyEmpty = data.events.length === 0 && data.tasks.length === 0 && data.routines.length === 0;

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
          {planError && (
            <p className="view-intro" role="alert">Daily planning unavailable: {planError}</p>
          )}
          <section className="focus-strip" aria-label="Current or next planned item">
            <div className="focus-time">
              <Clock3 aria-hidden="true" size={18} />
              <span>{focusItem ? statusLabel(focusItem, selectedDate) : planning ? "Planning" : "Open"}</span>
            </div>
            {focusItem ? (
              <div className="focus-copy">
                <h2>{focusItem.title}</h2>
                <p>
                  {formatTime(focusItem.start)} to {formatTime(focusItem.end)}
                  <span aria-hidden="true"> · </span>
                  <span>{focusItem.kind === "event" ? focusItem.detail : `Planned ${focusItem.kind} · ${focusItem.detail}`}</span>
                </p>
              </div>
            ) : (
              <div className="focus-copy">
                <h2>{planning ? "Building your plan" : "No scheduled blocks"}</h2>
                <p>{planning ? "LifeOS is fitting your priorities into open time." : "This day is yours to shape."}</p>
              </div>
            )}
          </section>

          <section className="timeline-section" aria-labelledby="timeline-title">
            <div className="section-heading">
              <h2 id="timeline-title">Timeline</h2>
              <span>
                {planning ? "Planning…" : `${agenda.length} ${agenda.length === 1 ? "block" : "blocks"}`}
                {!planning && plan && plan.unscheduledEntityIds.length > 0
                  ? ` · ${plan.unscheduledEntityIds.length} couldn't fit`
                  : ""}
              </span>
            </div>
            {agenda.length > 0 ? (
              <ol className="timeline">
                {agenda.map((item) => (
                  <li key={item.id} className="timeline-item">
                    <time dateTime={item.start.toISOString()}>{formatTime(item.start)}</time>
                    <div className="timeline-marker" data-type={item.schedulingType} />
                    <div className="timeline-content">
                      <div>
                        <h3>{item.title}</h3>
                        <p>
                          {formatTime(item.end)} · {item.kind === "event" ? item.detail : `Planned ${item.kind} · ${item.detail}`}
                        </p>
                      </div>
                      <span className="type-label" data-type={item.schedulingType}>
                        {item.schedulingType}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="empty-line">
                <span />
                <p>{planning ? "Planning open time…" : "No events or planned focus blocks on this day."}</p>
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
