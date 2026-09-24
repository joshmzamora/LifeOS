"use client";

import type { ApplyLifeChangeProposalResponse, LifeChangeProposal, LifeOSCommand } from "@lifeos/commands";
import type { LifeOSSnapshot, Task } from "@lifeos/core";
import type { SchedulePlan } from "@lifeos/scheduler";
import { AlertTriangle, CalendarClock, Check, Clock3, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ConfirmActionSheet } from "@/components/confirm-action-sheet";
import itemStyles from "./item-management.module.css";
import todayStyles from "./today-view.module.css";
import { DayStrip } from "@/components/day-strip";
import { CoordinatorComposer } from "@/components/coordinator-composer";
import { DeferWorkSessionSheet, type DeferWorkSessionSelection } from "@/components/defer-work-session-sheet";
import { Onboarding } from "@/components/onboarding";
import {
  CommittedPlan,
  PlanPreview,
  type PlanPreviewState,
} from "@/components/plan-preview";
import { TodayTodoList } from "@/components/today-todo-list";
import {
  endOfLocalDay,
  expandEvents,
  formatTime,
  isSameLocalDay,
  startOfLocalDay,
} from "@/lib/dates/calendar";
import {
  createCommittedPlanViewModel,
  createPlanPreviewViewModel,
} from "@/lib/planning/plan-preview-client";
import { getWhatNow } from "@/lib/planning/what-now";
import { detectScheduleDrift } from "@/lib/notifications/notification-coordinator";
import { LifeChangeRequestError } from "@/lib/commands/life-change-client";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";

interface TodayViewProps {
  data: LifeOSSnapshot;
  selectedDate: Date;
  onSelectDate(date: Date): void;
  onAdd(): void;
  onAddTask(): void;
  onAddRoutine(): void;
  onToggleTask(id: string): void;
  onEditEvent(id: string): void;
  onDeleteEvent(id: string): Promise<void>;
  onEditTask(id: string): void;
  onDeleteTask(id: string): Promise<void>;
  onStartSession(id: string): void;
  onCompleteSession(id: string): void;
  onSkipSession(id: string): void;
  onProposeDeferSession(
    id: string,
    window: import("@lifeos/scheduler").SchedulerWindow,
    preferences: LifeOSPreferences,
    notBefore?: string,
  ): Promise<LifeChangeProposal>;
  onProposeReplan(date: Date, preferences: LifeOSPreferences, notBefore?: string): Promise<LifeChangeProposal>;
  onApplyProposal(proposalId: string): Promise<ApplyLifeChangeProposalResponse>;
  onProposeCommand(command: LifeOSCommand): Promise<LifeChangeProposal>;
  onProposalApplied(result: ApplyLifeChangeProposalResponse): void;
  requestedDeferSession?: { sessionId: string; key: string } | null;
  onRequestedDeferHandled?(): void;
  preferences: LifeOSPreferences;
  notificationDriftGraceMinutes?: number;
}

function WhatNowCard({
  data,
  selectedDate,
  preferences,
  fallback,
}: {
  data: LifeOSSnapshot;
  selectedDate: Date;
  preferences: LifeOSPreferences;
  fallback?: { title: string; start: Date; end: Date };
}) {
  if (!isSameLocalDay(selectedDate, new Date())) {
    return (
      <section className={`${todayStyles.focusCard} focus-strip`} aria-label="First scheduled item">
        <div className={todayStyles.focusKicker}><Clock3 aria-hidden="true" size={16} /><span>{fallback ? "First up" : "Open"}</span></div>
        <div className={todayStyles.focusCopy}>
          <h2>{fallback?.title ?? "No scheduled blocks"}</h2>
          <p>{fallback
            ? `${formatTime(fallback.start, preferences.timeFormat)} to ${formatTime(fallback.end, preferences.timeFormat)}`
            : "No scheduled items."}</p>
        </div>
      </section>
    );
  }

  const result = getWhatNow(data, new Date());
  const label = result.kind === "current_event"
    ? "Now"
    : result.kind === "in_progress_session"
      ? "In progress"
      : result.kind === "planned_session"
        ? "Scheduled now"
        : result.kind === "next_item"
          ? "Next"
          : "Open";
  return (
    <section className={`${todayStyles.focusCard} focus-strip`} aria-label="What should I do now">
      <div className={todayStyles.focusKicker}><Clock3 aria-hidden="true" size={16} /><span>{label}</span></div>
      <div className={todayStyles.focusCopy}>
        <h2>{result.kind === "open" ? "Nothing scheduled" : result.title}</h2>
        <p>{result.kind === "open"
          ? result.message
          : `${formatTime(new Date(result.start), preferences.timeFormat)} to ${formatTime(new Date(result.end), preferences.timeFormat)}`}</p>
      </div>
    </section>
  );
}

export function TodayView({
  data,
  selectedDate,
  onSelectDate,
  onAdd,
  onAddTask,
  onAddRoutine,
  onToggleTask,
  onEditEvent,
  onDeleteEvent,
  onEditTask,
  onDeleteTask,
  onStartSession,
  onCompleteSession,
  onSkipSession,
  onProposeDeferSession,
  onProposeReplan,
  onApplyProposal,
  onProposeCommand,
  onProposalApplied,
  requestedDeferSession,
  onRequestedDeferHandled,
  preferences,
  notificationDriftGraceMinutes = 15,
}: TodayViewProps) {
  const [now, setNow] = useState(() => new Date());
  const [deleteEvent, setDeleteEvent] = useState<{ eventId: string; title: string; recurring: boolean } | null>(null);
  const [deletingEvent, setDeletingEvent] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const occurrences = expandEvents(
    data.events,
    startOfLocalDay(selectedDate),
    endOfLocalDay(selectedDate),
  );
  const isToday = isSameLocalDay(selectedDate, now);
  const driftSignals = isToday
    ? detectScheduleDrift(data, now.toISOString(), notificationDriftGraceMinutes).filter((signal) => {
        const session = data.workSessions.find((item) => item.id === signal.workSessionId);
        return session ? isSameLocalDay(new Date(session.plannedStart), selectedDate) : false;
      })
    : [];
  const dueTasks = data.tasks.filter(
    (task) => task.due && isSameLocalDay(new Date(task.due), selectedDate),
  );
  const isCompletelyEmpty = data.events.length === 0 && data.tasks.length === 0 && data.routines.length === 0 && data.workSessions.length === 0;
  const hasPlannableWork = data.tasks.some((task) => !task.completed && (task.estimatedMinutes ?? 0) > 0)
    || data.routines.some((routine) => routine.active);
  const selectedDayKey = startOfLocalDay(selectedDate).toISOString();
  const committedBlocks = createCommittedPlanViewModel(data, selectedDate);
  const focusFallback = [
    ...occurrences.map((item) => ({ title: item.title, start: item.start, end: item.end })),
    ...committedBlocks
      .filter((block) => block.entityType !== "workSession" || block.status === "planned")
      .map((block) => ({ title: block.title, start: new Date(block.start), end: new Date(block.end) })),
  ].sort((a, b) => a.start.getTime() - b.start.getTime())[0];
  const requestSequence = useRef(0);
  const [planPreviewState, setPlanPreviewState] = useState<PlanPreviewState>({ status: "idle" });
  const [previewPlan, setPreviewPlan] = useState<SchedulePlan | null>(null);
  const [lifeChangeProposal, setLifeChangeProposal] = useState<LifeChangeProposal | null>(null);
  const [previewDayKey, setPreviewDayKey] = useState(selectedDayKey);
  const [deferSessionId, setDeferSessionId] = useState<string | null>(null);

  useEffect(() => {
    requestSequence.current += 1;
  }, [selectedDayKey]);

  const activePlanPreviewState: PlanPreviewState = previewDayKey === selectedDayKey
    ? planPreviewState
    : { status: "idle" };
  const activePreviewPlan = previewDayKey === selectedDayKey ? previewPlan : null;
  const activeDeferSessionId = requestedDeferSession?.sessionId ?? deferSessionId;

  async function planMyDay(notBefore?: string) {
    const requestId = ++requestSequence.current;
    setPreviewDayKey(selectedDayKey);
    setPreviewPlan(null);
    setLifeChangeProposal(null);
    setPlanPreviewState({ status: "loading" });

    try {
      const proposal = await onProposeReplan(selectedDate, preferences, notBefore);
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
        message: "LifeOS couldn’t build this plan preview. Your current schedule is unchanged; try again.",
      });
    }
  }

  async function moveSession(sessionId: string, selection: DeferWorkSessionSelection) {
    const requestId = ++requestSequence.current;
    setPreviewDayKey(selectedDayKey);
    setPreviewPlan(null);
    setLifeChangeProposal(null);
    setPlanPreviewState({ status: "loading" });
    try {
      const proposal = await onProposeDeferSession(sessionId, selection.window, preferences, selection.notBefore);
      if (requestId !== requestSequence.current) return;
      const schedule = proposal.preview?.schedule;
      if (!schedule) throw new Error("LifeOS did not return a move preview.");
      const plan: SchedulePlan = {
        generatedAt: selectedDayKey,
        inputFingerprint: schedule.inputFingerprint,
        blocks: schedule.blocks,
        unscheduled: schedule.unscheduled,
        unscheduledEntityIds: [...new Set(schedule.unscheduled.map((item) => item.entityId))],
      };
      setLifeChangeProposal(proposal);
      setDeferSessionId(null);
      setPreviewPlan(plan);
      setPlanPreviewState({ status: "ready", preview: createPlanPreviewViewModel(plan, data) });
    } catch {
      if (requestId !== requestSequence.current) return;
      setPlanPreviewState({ status: "error", message: "LifeOS could not find a valid later slot. Nothing changed." });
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
          : "LifeOS couldn’t apply this plan. Nothing changed; refresh and try again.",
      });
    }
  }

  async function confirmDeleteEvent() {
    if (!deleteEvent || deletingEvent) return;
    setDeletingEvent(true);
    try {
      await onDeleteEvent(deleteEvent.eventId);
      setDeleteEvent(null);
    } finally {
      setDeletingEvent(false);
    }
  }

  const busy = activePlanPreviewState.status === "loading" || activePlanPreviewState.status === "applying";

  return (
    <div className={`view today-view ${todayStyles.view}`}>
      <header className={`view-header ${todayStyles.header}`}>
        <div>
          <p className={`eyebrow ${todayStyles.eyebrow}`}>
            {isToday ? "Today" : selectedDate.toLocaleDateString("en", { weekday: "long" })}
          </p>
          <h1 className={todayStyles.title}>
            <span className="today-date-default">{selectedDate.toLocaleDateString("en", { month: "long", day: "numeric" })}</span>
            <span className="today-date-phone">{selectedDate.toLocaleDateString("en", { weekday: "long", month: "short", day: "numeric" })}</span>
          </h1>
        </div>
        <div className={`${itemStyles.headerActions} ${todayStyles.headerActions}`}>
          {(hasPlannableWork || activePlanPreviewState.status !== "idle") && (
            <button
              className={`add-button ${todayStyles.secondaryAction}`}
              type="button"
              onClick={() => void planMyDay()}
              disabled={busy}
            >
              <CalendarClock aria-hidden="true" size={18} />
              <span>{activePlanPreviewState.status === "loading" ? "Planning…" : "Plan my day"}</span>
            </button>
          )}
          <button className={`add-button ${todayStyles.primaryAction}`} type="button" onClick={onAdd} disabled={busy}>
            <Plus aria-hidden="true" size={18} />
            <span>Add item</span>
          </button>
        </div>
      </header>

      <CoordinatorComposer
        snapshot={data}
        preferences={preferences}
        onPropose={onProposeCommand}
        onApply={onApplyProposal}
        onApplied={onProposalApplied}
      />

      {driftSignals.length > 0 && (
        <section className={`drift-alert ${todayStyles.driftAlert}`} aria-labelledby="drift-title">
          <AlertTriangle aria-hidden="true" size={18} />
          <div>
            <strong id="drift-title">Your plan has drifted</strong>
            <p>{driftSignals.length === 1 ? driftSignals[0].message : `${driftSignals.length} work sessions need attention.`}</p>
          </div>
          <button type="button" onClick={() => void planMyDay(now.toISOString())}>Preview replan</button>
        </section>
      )}

      <DayStrip selectedDate={selectedDate} onSelect={onSelectDate} />

      {isCompletelyEmpty ? (
        <Onboarding onAddEvent={onAdd} onAddTask={onAddTask} onAddRoutine={onAddRoutine} />
      ) : (
        <div className={todayStyles.dayCanvas}>
          <main className={todayStyles.scheduleColumn}>
            <WhatNowCard data={data} selectedDate={selectedDate} preferences={preferences} fallback={focusFallback} />

            <CommittedPlan
              blocks={committedBlocks}
              timeFormat={preferences.timeFormat}
              onStartSession={onStartSession}
              onCompleteSession={onCompleteSession}
              onSkipSession={onSkipSession}
              onDeferSession={setDeferSessionId}
            />
            <PlanPreview state={activePlanPreviewState} timeFormat={preferences.timeFormat} onApply={() => void applyCurrentPlan()} />

            <section className={`timeline-section ${todayStyles.schedulePanel}`} aria-labelledby="timeline-title">
              <div className={`section-heading ${todayStyles.sectionHeading}`}>
                <div>
                  <span className={todayStyles.sectionKicker}>Schedule</span>
                  <h2 id="timeline-title">Your day</h2>
                </div>
                <span>{occurrences.length} event{occurrences.length === 1 ? "" : "s"}</span>
              </div>
              {occurrences.length > 0 ? (
                <ol className={`timeline ${todayStyles.timeline}`}>
                  {occurrences.map((occurrence) => {
                    const currentOccurrence = isToday && now >= occurrence.start && now < occurrence.end;
                    const pastOccurrence = isToday && now >= occurrence.end;
                    return (
                      <li
                        key={occurrence.occurrenceId}
                        className={`timeline-item ${todayStyles.timelineItem}`}
                        data-current={currentOccurrence}
                        data-past={pastOccurrence}
                        aria-current={currentOccurrence ? "time" : undefined}
                      >
                        <time className={todayStyles.time} dateTime={occurrence.start.toISOString()}>
                          <strong>{formatTime(occurrence.start, preferences.timeFormat)}</strong>
                          <span>{formatTime(occurrence.end, preferences.timeFormat)}</span>
                          {currentOccurrence && <em className="timeline-now-badge">Now</em>}
                        </time>
                        <div className={`timeline-marker ${todayStyles.marker}`} data-type={occurrence.schedulingType} />
                        <div className={`timeline-content ${todayStyles.timelineContent}`}>
                          <div>
                            <h3>{occurrence.title}</h3>
                            <p>
                              {occurrence.category}
                              {occurrence.recurrence ? " · Repeats weekly" : ""}
                            </p>
                          </div>
                          <div className={`${itemStyles.rowEnd} ${todayStyles.rowEnd}`}>
                            <div className={`${itemStyles.actions} ${todayStyles.itemActions}`} aria-label={`Manage ${occurrence.title}`}>
                              <button type="button" onClick={() => onEditEvent(occurrence.eventId)} aria-label={`Edit ${occurrence.title}`}>
                                <Pencil aria-hidden="true" size={14} />
                              </button>
                              <button
                                type="button"
                                className={itemStyles.danger}
                                onClick={() => setDeleteEvent({
                                  eventId: occurrence.eventId,
                                  title: occurrence.title,
                                  recurring: Boolean(occurrence.recurrence),
                                })}
                                aria-label={`Delete ${occurrence.title}`}
                              >
                                <Trash2 aria-hidden="true" size={14} />
                              </button>
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <div className={`empty-line ${todayStyles.emptySchedule}`}>
                  <Clock3 aria-hidden="true" size={18} />
                  <div><strong>No events yet</strong><p>This day is open. Add an event or plan focused work.</p></div>
                </div>
              )}
            </section>
          </main>

          <aside className={todayStyles.taskRail} aria-label="Tasks for this day">
            {isToday ? (
              <TodayTodoList
                tasks={data.tasks}
                selectedDate={selectedDate}
                now={now}
                onAddTask={onAddTask}
                onToggleTask={onToggleTask}
                onEditTask={onEditTask}
                onDeleteTask={onDeleteTask}
              />
            ) : dueTasks.length > 0 ? (
              <TaskList
                tasks={dueTasks}
                selectedDate={selectedDate}
                onToggleTask={onToggleTask}
                onEditTask={onEditTask}
                onDeleteTask={onDeleteTask}
              />
            ) : (
              <section className={todayStyles.openDay}>
                <span>Tasks</span>
                <h2>Nothing due</h2>
                <p>Keep the space open or add something you want to finish.</p>
                <button type="button" onClick={onAddTask}><Plus aria-hidden="true" size={15} /> Add task</button>
              </section>
            )}
          </aside>
        </div>
      )}

      <ConfirmActionSheet
        open={deleteEvent !== null}
        title={deleteEvent?.recurring ? "Delete recurring event?" : "Delete event?"}
        message={deleteEvent
          ? `“${deleteEvent.title}”${deleteEvent.recurring ? " and all of its occurrences" : ""} will be removed. This cannot be undone.`
          : ""}
        confirmLabel="Delete Event"
        destructive
        pending={deletingEvent}
        onCancel={() => setDeleteEvent(null)}
        onConfirm={() => void confirmDeleteEvent()}
      />

      {activeDeferSessionId && (
        <DeferWorkSessionSheet
          title={data.tasks.find((task) => task.id === data.workSessions.find((session) => session.id === activeDeferSessionId)?.taskId)?.title ?? "this work session"}
          preferences={preferences}
          onClose={() => {
            setDeferSessionId(null);
            onRequestedDeferHandled?.();
          }}
          onSubmit={(selection) => {
            onRequestedDeferHandled?.();
            void moveSession(activeDeferSessionId, selection);
          }}
        />
      )}
    </div>
  );
}

function TaskList({
  tasks,
  selectedDate,
  onToggleTask,
  onEditTask,
  onDeleteTask,
}: {
  tasks: Task[];
  selectedDate: Date;
  onToggleTask(id: string): void;
  onEditTask(id: string): void;
  onDeleteTask(id: string): Promise<void>;
}) {
  const [deleteTask, setDeleteTask] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function confirmDeleteTask() {
    if (!deleteTask || deleting) return;
    setDeleting(true);
    try {
      await onDeleteTask(deleteTask.id);
      setDeleteTask(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="task-section" aria-labelledby="due-day-title">
      <div className="section-heading">
        <h2 id="due-day-title">Due {selectedDate.toLocaleDateString("en", { weekday: "long" })}</h2>
        <span>{tasks.filter((task) => !task.completed).length} open</span>
      </div>
      <ul className="task-list">
        {tasks.map((task) => (
          <li key={task.id} data-task-id={task.id} data-completed={task.completed}>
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
            <div className={itemStyles.rowEnd}>
              <span className="type-dot" data-type={task.schedulingType} aria-label={task.schedulingType} />
              <div className={itemStyles.actions} aria-label={`Manage ${task.title}`}>
                <button type="button" onClick={() => onEditTask(task.id)} aria-label={`Edit ${task.title}`}>
                  <Pencil aria-hidden="true" size={14} />
                </button>
                <button
                  type="button"
                  className={itemStyles.danger}
                  onClick={() => setDeleteTask(task)}
                  aria-label={`Delete ${task.title}`}
                >
                  <Trash2 aria-hidden="true" size={14} />
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <ConfirmActionSheet
        open={deleteTask !== null}
        title="Delete task?"
        message={deleteTask ? `“${deleteTask.title}” will be removed. This cannot be undone.` : ""}
        confirmLabel="Delete Task"
        destructive
        pending={deleting}
        onCancel={() => setDeleteTask(null)}
        onConfirm={() => void confirmDeleteTask()}
      />
    </section>
  );
}
