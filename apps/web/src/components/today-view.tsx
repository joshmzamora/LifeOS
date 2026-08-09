import type { LifeOSSnapshot, Task } from "@lifeos/core";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock3,
  Plus,
  RefreshCw,
} from "lucide-react";
import { DayStrip } from "@/components/day-strip";
import { Onboarding } from "@/components/onboarding";
import {
  endOfLocalDay,
  expandEvents,
  formatTime,
  isSameLocalDay,
  startOfLocalDay,
} from "@/lib/dates/calendar";
import {
  attentionItems,
  executionBlocksForDate,
  progressSummary,
  selectCurrentBlock,
  selectNextBlocks,
  type ExecutionBlock,
  type PersistedPlanView,
  type ProgressSummary,
} from "@/lib/plan/today-execution";

interface TodayViewProps {
  data: LifeOSSnapshot;
  plan: PersistedPlanView | null;
  planLoading: boolean;
  planError: string | null;
  replanning: boolean;
  selectedDate: Date;
  onSelectDate(date: Date): void;
  onAdd(): void;
  onToggleTask(id: string): void;
  onReplan(): void;
}

function statusCopy(summary: ProgressSummary): { title: string; detail: string } {
  if (summary.status === "empty") {
    return { title: "No plan yet", detail: "Replan to turn your commitments into an execution order." };
  }
  if (summary.status === "complete") {
    return { title: "Plan complete", detail: "Every planned block for this day is marked complete." };
  }
  if (summary.status === "attention") {
    const parts = [];
    if (summary.missedBlocks > 0) parts.push(`${summary.missedBlocks} missed block${summary.missedBlocks === 1 ? "" : "s"}`);
    if (summary.overdueTasks > 0) parts.push(`${summary.overdueTasks} overdue task${summary.overdueTasks === 1 ? "" : "s"}`);
    return { title: "Needs attention", detail: parts.join(" · ") };
  }
  return { title: "On track", detail: "No planned block has slipped behind the current time." };
}

function BlockRow({ item }: { item: ExecutionBlock }) {
  return (
    <li className="plan-block-row" data-completed={item.completed}>
      <time dateTime={item.block.start}>{formatTime(item.start)}</time>
      <div>
        <strong>{item.title}</strong>
        <p>
          {formatTime(item.start)}–{formatTime(item.end)}
          {item.block.reason ? ` · ${item.block.reason}` : ""}
        </p>
      </div>
      {item.completed && <CheckCircle2 aria-label="Completed" size={17} />}
    </li>
  );
}

export function TodayView({
  data,
  plan,
  planLoading,
  planError,
  replanning,
  selectedDate,
  onSelectDate,
  onAdd,
  onToggleTask,
  onReplan,
}: TodayViewProps) {
  const now = new Date();
  const isToday = isSameLocalDay(selectedDate, now);
  const occurrences = expandEvents(
    data.events,
    startOfLocalDay(selectedDate),
    endOfLocalDay(selectedDate),
  );
  const fixedEvents = occurrences.filter((item) => item.schedulingType === "fixed");
  const currentFixedEvent = isToday
    ? fixedEvents.find((item) => item.start <= now && item.end > now)
    : undefined;
  const blocks = executionBlocksForDate(data, plan, selectedDate);
  const currentBlock = isToday ? selectCurrentBlock(blocks, now) : null;
  const nextBlocks = selectNextBlocks(blocks, now, selectedDate).slice(0, 5);
  const attention = attentionItems(data, plan, now);
  const progress = progressSummary(data, blocks, now);
  const progressCopy = statusCopy(progress);
  const dueTasks = data.tasks.filter(
    (task) => task.due && isSameLocalDay(new Date(task.due), selectedDate),
  );
  const isCompletelyEmpty = data.events.length === 0 && data.tasks.length === 0 && !plan;
  const focus = currentBlock ?? nextBlocks[0] ?? null;

  return (
    <div className="view today-view">
      <header className="view-header execution-header">
        <div>
          <p className="eyebrow">{isToday ? "Today" : selectedDate.toLocaleDateString("en", { weekday: "long" })}</p>
          <h1>{selectedDate.toLocaleDateString("en", { month: "long", day: "numeric" })}</h1>
        </div>
        <div className="today-actions">
          <button className="replan-button" type="button" onClick={onReplan} disabled={replanning}>
            <RefreshCw aria-hidden="true" size={16} className={replanning ? "spin" : undefined} />
            <span>{replanning ? "Replanning" : "Replan"}</span>
          </button>
          <button className="add-button" type="button" onClick={onAdd}>
            <Plus aria-hidden="true" size={18} />
            <span>Add</span>
          </button>
        </div>
      </header>

      <DayStrip selectedDate={selectedDate} onSelect={onSelectDate} />

      {planError && <div className="plan-error" role="alert">{planError}</div>}

      {isCompletelyEmpty ? (
        <Onboarding onManualEntry={onAdd} />
      ) : (
        <>
          <section className="execution-grid" aria-label="Today's execution status">
            <article className="now-card">
              <p className="eyebrow">What should I do now?</p>
              {planLoading ? (
                <div className="plan-loading-card">Loading your active plan…</div>
              ) : currentFixedEvent && !currentBlock ? (
                <>
                  <span className="now-status"><Clock3 size={15} aria-hidden="true" /> Fixed commitment</span>
                  <h2>{currentFixedEvent.title}</h2>
                  <p>{formatTime(currentFixedEvent.start)}–{formatTime(currentFixedEvent.end)}</p>
                </>
              ) : focus ? (
                <>
                  <span className="now-status"><Clock3 size={15} aria-hidden="true" /> {currentBlock ? "Current block" : isToday ? "Next block" : "First planned block"}</span>
                  <h2>{focus.title}</h2>
                  <p>{formatTime(focus.start)}–{formatTime(focus.end)}{focus.block.reason ? ` · ${focus.block.reason}` : ""}</p>
                </>
              ) : (
                <>
                  <span className="now-status"><Clock3 size={15} aria-hidden="true" /> Open</span>
                  <h2>{plan ? "No planned work in this window" : "No active plan yet"}</h2>
                  <p>{plan ? "Use the open time intentionally or replan after your commitments change." : "Use Replan to generate a deterministic execution plan."}</p>
                </>
              )}
            </article>

            <article className="progress-card">
              <p className="eyebrow">Am I on track?</p>
              <div className="progress-status" data-status={progress.status}>
                {progress.status === "attention" ? <AlertTriangle size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}
                <strong>{progressCopy.title}</strong>
              </div>
              <p>{progressCopy.detail}</p>
              <div className="progress-metrics">
                <div><strong>{progress.completedBlocks}/{progress.plannedBlocks}</strong><span>blocks done</span></div>
                <div><strong>{progress.actualMinutes}/{progress.plannedMinutes}</strong><span>actual / planned min</span></div>
              </div>
            </article>
          </section>

          <section className="execution-section" aria-labelledby="next-title">
            <div className="section-heading">
              <h2 id="next-title">What matters next?</h2>
              <span>{nextBlocks.length} upcoming</span>
            </div>
            {nextBlocks.length > 0 ? (
              <ol className="plan-block-list">
                {nextBlocks.map((item) => <BlockRow key={item.block.id} item={item} />)}
              </ol>
            ) : (
              <div className="empty-line"><span /><p>No upcoming planned blocks for this day.</p></div>
            )}
          </section>

          <section className="execution-section" aria-labelledby="fixed-title">
            <div className="section-heading">
              <h2 id="fixed-title">Fixed commitments</h2>
              <span>{fixedEvents.length} event{fixedEvents.length === 1 ? "" : "s"}</span>
            </div>
            {fixedEvents.length > 0 ? (
              <ol className="fixed-event-list">
                {fixedEvents.map((occurrence) => (
                  <li key={occurrence.occurrenceId}>
                    <time dateTime={occurrence.start.toISOString()}>{formatTime(occurrence.start)}</time>
                    <div><strong>{occurrence.title}</strong><p>{formatTime(occurrence.start)}–{formatTime(occurrence.end)} · {occurrence.category}</p></div>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="empty-line"><span /><p>No fixed events on this day.</p></div>
            )}
          </section>

          {attention.length > 0 && (
            <section className="execution-section attention-section" aria-labelledby="attention-title">
              <div className="section-heading">
                <h2 id="attention-title">Overdue &amp; unscheduled</h2>
                <span>{attention.length} need attention</span>
              </div>
              <ul className="attention-list">
                {attention.map((item) => (
                  <li key={item.key} data-overdue={item.overdue}>
                    <AlertTriangle aria-hidden="true" size={16} />
                    <div><strong>{item.title}</strong><p>{item.reason}</p></div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {dueTasks.length > 0 && <TaskList tasks={dueTasks} onToggleTask={onToggleTask} />}
        </>
      )}
    </div>
  );
}

function TaskList({ tasks, onToggleTask }: { tasks: Task[]; onToggleTask(id: string): void }) {
  return (
    <section className="task-section" aria-labelledby="due-today-title">
      <div className="section-heading">
        <h2 id="due-today-title">Due this day</h2>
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
              <small>{task.priority} priority{task.estimatedMinutes ? ` · ${task.estimatedMinutes} min` : ""}</small>
            </div>
            <span className="type-dot" data-type={task.schedulingType} aria-label={task.schedulingType} />
          </li>
        ))}
      </ul>
    </section>
  );
}
