"use client";

import type { ExecutionRecord, LifeOSSnapshot, Task } from "@lifeos/core";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock3,
  Play,
  Plus,
  RefreshCw,
  SkipForward,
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
import type { ExecutionAction } from "@/worker/execution-orchestration";

interface TodayViewProps {
  data: LifeOSSnapshot;
  plan: PersistedPlanView | null;
  planLoading: boolean;
  planError: string | null;
  replanning: boolean;
  executionRecords: ExecutionRecord[];
  executionLoading: boolean;
  executionError: string | null;
  actingBlockId: string | null;
  selectedDate: Date;
  onSelectDate(date: Date): void;
  onAdd(): void;
  onToggleTask(id: string): void;
  onReplan(): void;
  onExecute(plannedBlockId: string, action: ExecutionAction, actualMinutes?: number): void;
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
    if (summary.partialBlocks > 0) parts.push(`${summary.partialBlocks} partial`);
    if (summary.skippedBlocks > 0) parts.push(`${summary.skippedBlocks} skipped`);
    if (summary.overdueTasks > 0) parts.push(`${summary.overdueTasks} overdue task${summary.overdueTasks === 1 ? "" : "s"}`);
    return { title: "Needs attention", detail: parts.join(" · ") };
  }
  return { title: "On track", detail: "No actionable planned block has slipped behind the current time." };
}

function BlockRow({ item }: { item: ExecutionBlock }) {
  return (
    <li className="plan-block-row" data-state={item.executionState}>
      <time dateTime={item.block.start}>{formatTime(item.start)}</time>
      <div>
        <strong>{item.title}</strong>
        <p>
          {formatTime(item.start)}–{formatTime(item.end)}
          {item.block.reason ? ` · ${item.block.reason}` : ""}
        </p>
      </div>
      {item.executionState === "started" ? <span className="execution-state-badge">In progress</span> : null}
    </li>
  );
}

function ExecutionControls({
  item,
  busy,
  onExecute,
}: {
  item: ExecutionBlock;
  busy: boolean;
  onExecute(plannedBlockId: string, action: ExecutionAction, actualMinutes?: number): void;
}) {
  const duration = Math.max(1, Math.round((item.end.getTime() - item.start.getTime()) / 60_000));

  if (item.executionState === "pending") {
    return (
      <div className="execution-controls" aria-label={`Execution controls for ${item.title}`}>
        <button type="button" className="execution-primary" disabled={busy} onClick={() => onExecute(item.block.id, "start")}>
          <Play aria-hidden="true" size={15} /> Start
        </button>
        <button type="button" className="execution-secondary" disabled={busy} onClick={() => onExecute(item.block.id, "skip")}>
          <SkipForward aria-hidden="true" size={15} /> Skip
        </button>
      </div>
    );
  }

  if (item.executionState === "started") {
    return (
      <div className="execution-controls execution-controls-started" aria-label={`Execution controls for ${item.title}`}>
        <button type="button" className="execution-primary" disabled={busy} onClick={() => onExecute(item.block.id, "complete")}>
          <CheckCircle2 aria-hidden="true" size={15} /> Complete
        </button>
        {duration > 1 ? (
          <form
            className="partial-form"
            onSubmit={(event) => {
              event.preventDefault();
              const value = Number(new FormData(event.currentTarget).get("actualMinutes"));
              if (Number.isInteger(value) && value > 0 && value < duration) {
                onExecute(item.block.id, "partial", value);
              }
            }}
          >
            <label>
              <span>Partial minutes</span>
              <input name="actualMinutes" type="number" min={1} max={duration - 1} step={1} required defaultValue={Math.min(15, duration - 1)} disabled={busy} />
            </label>
            <button type="submit" className="execution-secondary" disabled={busy}>Save partial</button>
          </form>
        ) : null}
      </div>
    );
  }

  return null;
}

export function TodayView({
  data,
  plan,
  planLoading,
  planError,
  replanning,
  executionRecords,
  executionLoading,
  executionError,
  actingBlockId,
  selectedDate,
  onSelectDate,
  onAdd,
  onToggleTask,
  onReplan,
  onExecute,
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
  const blocks = executionBlocksForDate(data, plan, selectedDate, executionRecords);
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
  const focusBusy = Boolean(focus && actingBlockId === focus.block.id);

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
      {executionError && <div className="plan-error" role="alert">{executionError}</div>}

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
                  <span className="now-status"><Clock3 size={15} aria-hidden="true" /> {focus.executionState === "started" ? "In progress" : currentBlock ? "Current block" : isToday ? "Next block" : "First planned block"}</span>
                  <h2>{focus.title}</h2>
                  <p>{formatTime(focus.start)}–{formatTime(focus.end)}{focus.block.reason ? ` · ${focus.block.reason}` : ""}</p>
                  {executionLoading ? <p className="execution-loading">Loading execution state…</p> : <ExecutionControls item={focus} busy={focusBusy} onExecute={onExecute} />}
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
              <div className="empty-line"><span /><p>No upcoming actionable blocks for this day.</p></div>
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
