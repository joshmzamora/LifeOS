import type { LifeOSSnapshot, Routine, SchedulingType, Task } from "@lifeos/core";
import type { SchedulePlan } from "@lifeos/scheduler";
import { Check, CheckCircle2, Clock3, Play, Plus } from "lucide-react";
import { DayStrip } from "@/components/day-strip";
import { Onboarding } from "@/components/onboarding";
import {
  endOfLocalDay,
  expandEvents,
  formatTime,
  isSameLocalDay,
  startOfLocalDay,
} from "@/lib/dates/calendar";
import { isExecutionActive, type ExecutableEntityType } from "@/lib/execution";

interface TodayViewProps {
  data: LifeOSSnapshot;
  selectedDate: Date;
  plan: SchedulePlan | null;
  planning: boolean;
  planError: string | null;
  executionError: string | null;
  executionPendingId: string | null;
  onSelectDate(date: Date): void;
  onAdd(): void;
  onToggleTask(id: string): void;
  onStartExecution(entityType: ExecutableEntityType, id: string): void;
  onCompleteExecution(entityType: ExecutableEntityType, id: string): void;
}

interface AgendaItem {
  id: string;
  entityId?: string;
  title: string;
  start: Date;
  end: Date;
  schedulingType: SchedulingType;
  kind: "event" | "task" | "routine";
  detail: string;
}

interface ActiveExecution {
  entityType: ExecutableEntityType;
  entity: Task | Routine;
}

function statusLabel(item: AgendaItem, selectedDate: Date, isRunning: boolean): string {
  if (isRunning) return "In progress";
  if (!isSameLocalDay(selectedDate, new Date())) return "First up";
  const now = new Date();
  if (item.start <= now && item.end > now) return "Now";
  if (item.start > now) return "Next";
  return "Earlier";
}

function getActiveExecution(data: LifeOSSnapshot): ActiveExecution | null {
  const active = [
    ...data.tasks.map((entity) => ({ entityType: "task" as const, entity })),
    ...data.routines.map((entity) => ({ entityType: "routine" as const, entity })),
  ]
    .filter(({ entity }) => isExecutionActive(entity))
    .sort(
      (first, second) =>
        Date.parse(first.entity.actual!.startedAt!) - Date.parse(second.entity.actual!.startedAt!),
    );
  return active[0] ?? null;
}

function activeFallbackItem(active: ActiveExecution, now: Date): AgendaItem {
  const startedAt = new Date(active.entity.actual!.startedAt!);
  const estimatedMinutes = "estimatedMinutes" in active.entity
    ? active.entity.estimatedMinutes ?? 30
    : 30;
  const estimatedEnd = startedAt.getTime() + estimatedMinutes * 60_000;
  return {
    id: `active:${active.entityType}:${active.entity.id}`,
    entityId: active.entity.id,
    title: active.entity.title,
    start: startedAt,
    end: new Date(Math.max(estimatedEnd, now.getTime() + 5 * 60_000)),
    schedulingType: active.entity.schedulingType,
    kind: active.entityType,
    detail: `Started at ${formatTime(startedAt)}`,
  };
}

export function TodayView({
  data,
  selectedDate,
  plan,
  planning,
  planError,
  executionError,
  executionPendingId,
  onSelectDate,
  onAdd,
  onToggleTask,
  onStartExecution,
  onCompleteExecution,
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
      entityId: block.entityId,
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
  const activeExecution = isSameLocalDay(selectedDate, now) ? getActiveExecution(data) : null;
  const activePlannedItem = activeExecution
    ? plannedItems.find((item) => item.entityId === activeExecution.entity.id)
    : undefined;
  const focusItem = activeExecution
    ? activePlannedItem ?? activeFallbackItem(activeExecution, now)
    : isSameLocalDay(selectedDate, now)
      ? agenda.find((item) => item.end > now)
      : agenda[0];
  const isFocusRunning = Boolean(
    activeExecution && focusItem?.entityId === activeExecution.entity.id,
  );
  const dueTasks = data.tasks.filter(
    (task) => task.due && isSameLocalDay(new Date(task.due), selectedDate),
  );
  const isCompletelyEmpty = data.events.length === 0 && data.tasks.length === 0 && data.routines.length === 0;
  const canExecuteFocus = Boolean(
    isSameLocalDay(selectedDate, now) &&
    focusItem?.entityId &&
    (focusItem.kind === "task" || focusItem.kind === "routine"),
  );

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
          {executionError && (
            <p className="view-intro" role="alert">Execution update failed: {executionError}</p>
          )}
          <section className="focus-strip" aria-label="Current or next planned item">
            <div className="focus-time">
              <Clock3 aria-hidden="true" size={18} />
              <span>{focusItem ? statusLabel(focusItem, selectedDate, isFocusRunning) : planning ? "Planning" : "Open"}</span>
            </div>
            {focusItem ? (
              <div className="focus-copy">
                <h2>{focusItem.title}</h2>
                <p>
                  {isFocusRunning
                    ? focusItem.detail
                    : `${formatTime(focusItem.start)} to ${formatTime(focusItem.end)}`}
                  <span aria-hidden="true"> · </span>
                  <span>{focusItem.kind === "event" ? focusItem.detail : `Planned ${focusItem.kind} · ${focusItem.detail}`}</span>
                </p>
                {canExecuteFocus && focusItem.entityId && (
                  <button
                    className="add-button"
                    type="button"
                    disabled={executionPendingId === focusItem.entityId}
                    onClick={() => {
                      if (focusItem.kind !== "task" && focusItem.kind !== "routine") return;
                      if (isFocusRunning) onCompleteExecution(focusItem.kind, focusItem.entityId!);
                      else onStartExecution(focusItem.kind, focusItem.entityId!);
                    }}
                  >
                    {isFocusRunning ? <CheckCircle2 aria-hidden="true" size={17} /> : <Play aria-hidden="true" size={17} />}
                    <span>
                      {executionPendingId === focusItem.entityId
                        ? isFocusRunning ? "Completing…" : "Starting…"
                        : isFocusRunning ? "Complete" : "Start now"}
                    </span>
                  </button>
                )}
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
