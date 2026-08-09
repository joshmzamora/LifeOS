"use client";

import type { ApplyLifeChangeProposalResponse, LifeChangeProposal } from "@lifeos/commands";
import type { LifeOSSnapshot, Task } from "@lifeos/core";
import type { SchedulePlan } from "@lifeos/scheduler";
import { CalendarClock, Check, Clock3, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import styles from "./item-management.module.css";
import { DayStrip } from "@/components/day-strip";
import { Onboarding } from "@/components/onboarding";
import {
  CommittedPlan,
  PlanPreview,
  type PlanPreviewState,
} from "@/components/plan-preview";
import {
  endOfLocalDay,
  expandEvents,
  formatTime,
  isSameLocalDay,
  startOfLocalDay,
  type EventOccurrence,
} from "@/lib/dates/calendar";
import {
  createCommittedPlanViewModel,
  createPlanPreviewViewModel,
} from "@/lib/planning/plan-preview-client";
import { LifeChangeRequestError } from "@/lib/commands/life-change-client";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";

interface TodayViewProps {
  data: LifeOSSnapshot;
  selectedDate: Date;
  onSelectDate(date: Date): void;
  onAdd(): void;
  onToggleTask(id: string): void;
  onEditEvent(id: string): void;
  onDeleteEvent(id: string): Promise<void>;
  onEditTask(id: string): void;
  onDeleteTask(id: string): Promise<void>;
  onStartTask(id: string): void;
  onProposeReplan(date: Date, preferences: LifeOSPreferences): Promise<LifeChangeProposal>;
  onApplyProposal(proposalId: string): Promise<ApplyLifeChangeProposalResponse>;
  onProposalApplied(result: ApplyLifeChangeProposalResponse): void;
  preferences: LifeOSPreferences;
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
  onEditEvent,
  onDeleteEvent,
  onEditTask,
  onDeleteTask,
  onStartTask,
  onProposeReplan,
  onApplyProposal,
  onProposalApplied,
  preferences,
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
  const selectedDayKey = startOfLocalDay(selectedDate).toISOString();
  const committedBlocks = createCommittedPlanViewModel(data, selectedDate);
  const requestSequence = useRef(0);
  const [planPreviewState, setPlanPreviewState] = useState<PlanPreviewState>({ status: "idle" });
  const [previewPlan, setPreviewPlan] = useState<SchedulePlan | null>(null);
  const [lifeChangeProposal, setLifeChangeProposal] = useState<LifeChangeProposal | null>(null);
  const [previewDayKey, setPreviewDayKey] = useState(selectedDayKey);

  useEffect(() => {
    requestSequence.current += 1;
  }, [selectedDayKey]);

  const activePlanPreviewState: PlanPreviewState = previewDayKey === selectedDayKey
    ? planPreviewState
    : { status: "idle" };
  const activePreviewPlan = previewDayKey === selectedDayKey ? previewPlan : null;

  async function planMyDay() {
    const requestId = ++requestSequence.current;
    setPreviewDayKey(selectedDayKey);
    setPreviewPlan(null);
    setLifeChangeProposal(null);
    setPlanPreviewState({ status: "loading" });

    try {
      const proposal = await onProposeReplan(selectedDate, preferences);
      if (requestId !== requestSequence.current) return;
      const schedule = proposal.preview?.schedule;
      if (!schedule) throw new Error("LifeOS did not return a replan preview.");
      const plan: SchedulePlan = {
        generatedAt: selectedDayKey,
        inputFingerprint: schedule.inputFingerprint,
        blocks: schedule.blocks,
        unscheduled: schedule.unscheduled,
        unscheduledEntityIds: [...new Set(schedule.unscheduled.map((item) => item.entityId))],
      };
      setLifeChangeProposal(proposal);
      setPreviewPlan(plan);
      setPlanPreviewState({
        status: "ready",
        preview: createPlanPreviewViewModel(plan, data),
      });
    } catch {
      if (requestId !== requestSequence.current) return;
      setPlanPreviewState({
        status: "error",
        message: "We couldn’t build a plan preview. Check the Worker connection and try again.",
      });
    }
  }

  async function applyCurrentPlan() {
    if (!activePreviewPlan || !lifeChangeProposal || activePlanPreviewState.status !== "ready") return;
    const preview = activePlanPreviewState.preview;
    const requestId = ++requestSequence.current;
    setPlanPreviewState({ status: "applying", preview });

    try {
      const result = await onApplyProposal(lifeChangeProposal.id);
      if (requestId !== requestSequence.current) return;
      onProposalApplied(result);
      setPreviewPlan(null);
      setLifeChangeProposal(null);
      setPlanPreviewState({
        status: "applied",
        count: activePreviewPlan.blocks.length,
        duplicate: result.status === "already_applied",
      });
    } catch (error) {
      if (requestId !== requestSequence.current) return;
      const stale = error instanceof LifeChangeRequestError && error.code === "stale_proposal";
      setPlanPreviewState({
        status: "error",
        message: stale
          ? "This preview is stale because your workspace changed. Build a new plan before applying it."
          : "We couldn’t apply this plan. Nothing was committed; try again after checking the Worker connection.",
      });
    }
  }

  const busy = activePlanPreviewState.status === "loading" || activePlanPreviewState.status === "applying";

  return (
    <div className="view today-view">
      <header className="view-header">
        <div>
          <p className="eyebrow">
            {isSameLocalDay(selectedDate, now) ? "Today" : selectedDate.toLocaleDateString("en", { weekday: "long" })}
          </p>
          <h1>{selectedDate.toLocaleDateString("en", { month: "long", day: "numeric" })}</h1>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}>
          <button
            className="add-button"
            type="button"
            onClick={() => void planMyDay()}
            disabled={busy}
          >
            <CalendarClock aria-hidden="true" size={18} />
            <span>{activePlanPreviewState.status === "loading" ? "Planning…" : "Plan My Day"}</span>
          </button>
          <button className="add-button" type="button" onClick={onAdd} disabled={busy}>
            <Plus aria-hidden="true" size={18} />
            <span>Add</span>
          </button>
        </div>
      </header>

      <DayStrip selectedDate={selectedDate} onSelect={onSelectDate} />

      <CommittedPlan
        blocks={committedBlocks}
        timeFormat={preferences.timeFormat}
        onStartTask={onStartTask}
        onCompleteTask={onToggleTask}
      />
      <PlanPreview state={activePlanPreviewState} timeFormat={preferences.timeFormat} onApply={() => void applyCurrentPlan()} />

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
                  {formatTime(focusOccurrence.start, preferences.timeFormat)} to {formatTime(focusOccurrence.end, preferences.timeFormat)}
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
                    <time dateTime={occurrence.start.toISOString()}>{formatTime(occurrence.start, preferences.timeFormat)}</time>
                    <div className="timeline-marker" data-type={occurrence.schedulingType} />
                    <div className="timeline-content">
                      <div>
                        <h3>{occurrence.title}</h3>
                        <p>
                          {formatTime(occurrence.end, preferences.timeFormat)} · {occurrence.category}
                          {occurrence.recurrence ? " · Weekly" : ""}
                        </p>
                      </div>
                      <div className={styles.rowEnd}>
                        <span className="type-label" data-type={occurrence.schedulingType}>
                          {occurrence.schedulingType}
                        </span>
                        <div className={styles.actions} aria-label={`Manage ${occurrence.title}`}>
                          <button type="button" onClick={() => onEditEvent(occurrence.eventId)} aria-label={`Edit ${occurrence.title}`}>
                            <Pencil aria-hidden="true" size={14} />
                          </button>
                          <button
                            type="button"
                            className={styles.danger}
                            onClick={() => {
                              const suffix = occurrence.recurrence ? " and all of its occurrences" : "";
                              if (window.confirm(`Delete “${occurrence.title}”${suffix}? This cannot be undone.`)) {
                                void onDeleteEvent(occurrence.eventId);
                              }
                            }}
                            aria-label={`Delete ${occurrence.title}`}
                          >
                            <Trash2 aria-hidden="true" size={14} />
                          </button>
                        </div>
                      </div>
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
            <TaskList
              tasks={dueTasks}
              onToggleTask={onToggleTask}
              onEditTask={onEditTask}
              onDeleteTask={onDeleteTask}
            />
          )}
        </>
      )}
    </div>
  );
}

function TaskList({
  tasks,
  onToggleTask,
  onEditTask,
  onDeleteTask,
}: {
  tasks: Task[];
  onToggleTask(id: string): void;
  onEditTask(id: string): void;
  onDeleteTask(id: string): Promise<void>;
}) {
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
            <div className={styles.rowEnd}>
              <span className="type-dot" data-type={task.schedulingType} aria-label={task.schedulingType} />
              <div className={styles.actions} aria-label={`Manage ${task.title}`}>
                <button type="button" onClick={() => onEditTask(task.id)} aria-label={`Edit ${task.title}`}>
                  <Pencil aria-hidden="true" size={14} />
                </button>
                <button
                  type="button"
                  className={styles.danger}
                  onClick={() => {
                    if (window.confirm(`Delete “${task.title}”? This cannot be undone.`)) {
                      void onDeleteTask(task.id);
                    }
                  }}
                  aria-label={`Delete ${task.title}`}
                >
                  <Trash2 aria-hidden="true" size={14} />
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
