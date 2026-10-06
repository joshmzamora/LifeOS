"use client";

import type { ApplyLifeChangeProposalResponse, LifeChangeProposal } from "@lifeos/commands";
import type { Event, SchedulingType, Task, TaskPriority } from "@lifeos/core";
import { ArrowLeft, CalendarClock, CalendarPlus, CheckSquare2, CircleDashed, Clock3, PencilLine, ShieldCheck, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent, type MouseEvent } from "react";
import type { NewEventInput, NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import { toDateInputValue } from "@/lib/dates/calendar";
import {
  clearFormDraft,
  draftHas,
  draftString,
  formDraftFromData,
  isStandaloneLifeOS,
  itemDraftStorageKey,
  readFormDraft,
  writeEditorRecoveryState,
  writeFormDraft,
  type FormDraft,
} from "@/lib/pwa/editor-recovery";
import { ConfirmActionSheet } from "./confirm-action-sheet";
import styles from "./item-management.module.css";

interface AddItemSheetProps {
  open: boolean;
  initialKind?: "event" | "task";
  initialDate?: Date;
  initialEndDate?: Date;
  editingEvent?: Event | null;
  editingTask?: Task | null;
  onClose(): void;
  onProposeEvent(input: NewEventInput, eventId?: string): Promise<LifeChangeProposal>;
  onProposeTask(
    input: NewTaskInput,
    requestedOutcome: "capture" | "capture_and_schedule",
  ): Promise<LifeChangeProposal>;
  onProposeTaskUpdate(id: string, input: NewTaskInput): Promise<LifeChangeProposal>;
  onApplyProposal(proposalId: string): Promise<ApplyLifeChangeProposalResponse>;
  onProposalApplied(result: ApplyLifeChangeProposalResponse): void;
  onDeleteEvent?(): Promise<void>;
  onDeleteTask?(): Promise<void>;
}

function nextHalfHour(date: Date): Date {
  const result = new Date(date);
  result.setSeconds(0, 0);
  result.setMinutes(Math.ceil(result.getMinutes() / 30) * 30);
  if (result.getTime() <= date.getTime()) result.setMinutes(result.getMinutes() + 30);
  return result;
}

function sameLocalDate(left: Date, right: Date): boolean {
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

export function defaultEventTimes(
  initialDate: Date | undefined,
  initialEndDate: Date | undefined,
  now = new Date(),
): { start: Date; end: Date } {
  if (initialDate && initialEndDate) {
    return { start: new Date(initialDate), end: new Date(initialEndDate) };
  }

  if (!initialDate) {
    const start = nextHalfHour(now);
    return { start, end: new Date(start.getTime() + 60 * 60 * 1_000) };
  }

  const selectedDay = new Date(initialDate);
  selectedDay.setHours(0, 0, 0, 0);
  if (!sameLocalDate(selectedDay, now)) {
    const start = new Date(selectedDay);
    start.setHours(9, 0, 0, 0);
    return { start, end: new Date(start.getTime() + 60 * 60 * 1_000) };
  }

  const basis = new Date(selectedDay);
  basis.setHours(now.getHours(), now.getMinutes(), 0, 0);
  let start = nextHalfHour(basis);
  if (!sameLocalDate(start, selectedDay)) {
    start = new Date(selectedDay);
    start.setHours(23, 30, 0, 0);
  }
  return { start, end: new Date(start.getTime() + 60 * 60 * 1_000) };
}

function timeInputValue(date: Date): string {
  return `${date.getHours().toString().padStart(2, "0")}:${date.getMinutes().toString().padStart(2, "0")}`;
}

function localDateTime(date: string, time: string): string {
  return new Date(`${date}T${time}:00`).toISOString();
}

export function taskDueFromDateInput(due: string): string | undefined {
  return due ? new Date(`${due}T23:59:59.999`).toISOString() : undefined;
}

const ESTIMATES = [15, 30, 45, 60, 90, 120, 180, 240];
const QUICK_ESTIMATES = [15, 30, 60] as const;
const MANUAL_CLASS_TITLES_CHANGE_EVENT = "lifeos:calendar-class-titles-change";

function publishCalendarEventTitleChange(detail: { type: "rename"; previousTitle: string; nextTitle: string } | { type: "delete"; title: string }) {
  window.dispatchEvent(new CustomEvent(MANUAL_CLASS_TITLES_CHANGE_EVENT, { detail }));
}

export function AddItemSheet({
  open,
  initialKind = "event",
  initialDate,
  initialEndDate,
  editingEvent,
  editingTask,
  onClose,
  onProposeEvent,
  onProposeTask,
  onProposeTaskUpdate,
  onApplyProposal,
  onProposalApplied,
  onDeleteEvent,
  onDeleteTask,
}: AddItemSheetProps) {
  const editing = editingEvent ?? editingTask ?? null;
  const editingKind = editingEvent ? "event" : editingTask ? "task" : null;
  const [kind, setKind] = useState<"event" | "task">(editingKind ?? initialKind);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirmationOpen, setDeleteConfirmationOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<LifeChangeProposal | null>(null);
  const [draft, setDraft] = useState<FormDraft | null>(null);
  const [draftVersion, setDraftVersion] = useState(0);

  const draftKey = itemDraftStorageKey(kind, editing?.id);
  const defaults = useMemo(() => {
    if (editingEvent) {
      const start = new Date(editingEvent.start);
      const end = new Date(editingEvent.end);
      return {
        date: toDateInputValue(start),
        start: timeInputValue(start),
        end: timeInputValue(end),
      };
    }
    const { start, end } = defaultEventTimes(initialDate, initialEndDate);
    return { date: toDateInputValue(start), start: timeInputValue(start), end: timeInputValue(end) };
  }, [editingEvent, initialDate, initialEndDate]);

  const clearDrafts = useCallback(() => {
    clearFormDraft(draftKey);
    if (!editing) {
      clearFormDraft(itemDraftStorageKey("event"));
      clearFormDraft(itemDraftStorageKey("task"));
    }
  }, [draftKey, editing]);

  const closeSheet = useCallback(() => {
    clearDrafts();
    onClose();
  }, [clearDrafts, onClose]);

  useEffect(() => {
    if (!open || !isStandaloneLifeOS()) return;
    const frame = window.requestAnimationFrame(() => {
      setDraft(readFormDraft(draftKey));
      setDraftVersion((current) => current + 1);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [draftKey, open]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (deleteConfirmationOpen) return;
      if (event.key === "Escape" && !submitting && !deleting && !applying) closeSheet();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [applying, closeSheet, deleteConfirmationOpen, deleting, open, submitting]);

  if (!open) return null;

  function persistDraft(form: HTMLFormElement) {
    const nextDraft = formDraftFromData(new FormData(form));
    setDraft(nextDraft);
    writeFormDraft(draftKey, nextDraft);
  }

  function selectKind(nextKind: "event" | "task") {
    if (nextKind === kind) return;
    setProposal(null);
    setFormError(null);
    setDeleteConfirmationOpen(false);
    setDraft(readFormDraft(itemDraftStorageKey(nextKind)));
    setDraftVersion((current) => current + 1);
    setKind(nextKind);
    writeEditorRecoveryState({ type: "item", kind: nextKind });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    persistDraft(event.currentTarget);
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    if (!title) {
      setFormError(`Add a title for this ${kind}.`);
      return;
    }

    if (kind === "event") {
      const date = String(form.get("date") ?? "");
      const start = String(form.get("start") ?? "");
      const end = String(form.get("end") ?? "");
      if (!date || !start || !end) {
        setFormError("Choose a date, start time, and end time for this event.");
        return;
      }
    }

    setSubmitting(true);
    setFormError(null);

    try {
      if (kind === "event") {
        const date = String(form.get("date"));
        const start = String(form.get("start"));
        const end = String(form.get("end"));
        const startIso = localDateTime(date, start);
        let endIso = localDateTime(date, end);
        if (new Date(endIso) <= new Date(startIso)) {
          const nextDay = new Date(endIso);
          nextDay.setDate(nextDay.getDate() + 1);
          endIso = nextDay.toISOString();
        }
        const repeats = form.get("repeats") === "weekly";
        const nextProposal = await onProposeEvent({
          title,
          start: startIso,
          end: endIso,
          category: String(form.get("category")),
          schedulingType: String(form.get("schedulingType")) as SchedulingType,
          recurrence: repeats
            ? {
                ...(editingEvent?.recurrence ?? { frequency: "weekly", interval: 1 }),
                frequency: "weekly",
                daysOfWeek: [new Date(startIso).getDay()],
              }
            : undefined,
          notes: String(form.get("notes") ?? "").trim() || undefined,
        }, editingEvent?.id);
        setProposal(nextProposal);
        return;
      }

      const due = String(form.get("due") ?? "");
      const estimate = String(form.get("estimatedMinutes") ?? "");
      const taskInput: NewTaskInput = {
        title,
        due: taskDueFromDateInput(due),
        estimatedMinutes: estimate ? Number(estimate) : undefined,
        priority: String(form.get("priority")) as TaskPriority,
        schedulingType: String(form.get("schedulingType")) as SchedulingType,
        notes: String(form.get("notes") ?? "").trim() || undefined,
      };
      if (editingTask) {
        const nextProposal = await onProposeTaskUpdate(editingTask.id, taskInput);
        setProposal(nextProposal);
        return;
      }
      const nextProposal = await onProposeTask(
        taskInput,
        form.get("planNow") === "on" ? "capture_and_schedule" : "capture",
      );
      setProposal(nextProposal);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : `This ${kind} could not be saved. Try again.`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApplyProposal() {
    if (!proposal || proposal.status !== "ready_for_review") return;
    setApplying(true);
    setFormError(null);
    try {
      const result = await onApplyProposal(proposal.id);
      if (editingEvent) {
        const updatedEvent = proposal.mutations.find((change) => change.entityType === "event")?.after;
        if (updatedEvent && "title" in updatedEvent && updatedEvent.title !== editingEvent.title) {
          publishCalendarEventTitleChange({
            type: "rename",
            previousTitle: editingEvent.title,
            nextTitle: updatedEvent.title,
          });
        }
      }
      onProposalApplied(result);
      closeSheet();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "This proposal could not be applied. Try again.");
    } finally {
      setApplying(false);
    }
  }

  async function handleDelete() {
    const action = kind === "event" ? onDeleteEvent : onDeleteTask;
    if (!action || deleting) return;
    setDeleting(true);
    setFormError(null);
    try {
      await action();
      if (editingEvent) publishCalendarEventTitleChange({ type: "delete", title: editingEvent.title });
      closeSheet();
    } catch {
      setFormError(`This ${kind} could not be deleted. Try again.`);
    } finally {
      setDeleting(false);
      setDeleteConfirmationOpen(false);
    }
  }

  const currentEvent = kind === "event" ? editingEvent : null;
  const currentTask = kind === "task" ? editingTask : null;
  const currentEstimate = currentTask?.estimatedMinutes;
  const estimateOptions = currentEstimate && !ESTIMATES.includes(currentEstimate)
    ? [...ESTIMATES, currentEstimate].sort((a, b) => a - b)
    : ESTIMATES;
  const busy = submitting || deleting || applying;
  const deleteLabel = editing?.title ?? `this ${kind}`;
  const recurringDelete = Boolean(editingEvent?.recurrence);
  const fallbackSchedulingType = editing?.schedulingType ?? (kind === "event" ? "fixed" : "flexible");
  const selectedSchedulingType = draftString(draft, "schedulingType", fallbackSchedulingType);

  async function handleQuickTaskEstimate(minutes: number) {
    const title = draftString(draft, "title", "").trim();
    if (!title) {
      setProposal(null);
      setFormError("Add a title before choosing a duration.");
      return;
    }

    const nextDraft: FormDraft = { ...(draft ?? {}), estimatedMinutes: String(minutes) };
    setDraft(nextDraft);
    writeFormDraft(draftKey, nextDraft);
    setSubmitting(true);
    setFormError(null);

    try {
      const due = draftString(nextDraft, "due", "");
      const taskInput: NewTaskInput = {
        title,
        due: taskDueFromDateInput(due),
        estimatedMinutes: minutes,
        priority: draftString(nextDraft, "priority", currentTask?.priority ?? "normal") as TaskPriority,
        schedulingType: draftString(nextDraft, "schedulingType", fallbackSchedulingType) as SchedulingType,
        notes: draftString(nextDraft, "notes", "").trim() || undefined,
      };
      const nextProposal = editingTask
        ? await onProposeTaskUpdate(editingTask.id, taskInput)
        : await onProposeTask(
            taskInput,
            draftHas(nextDraft, "planNow", true) ? "capture_and_schedule" : "capture",
          );
      setProposal(nextProposal);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "LifeOS could not update this task. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (proposal) {
    const blocks = proposal.preview?.schedule.blocks ?? [];
    const warning = proposal.preview?.schedule.unscheduled[0];
    const formatTime = (value: string) => new Intl.DateTimeFormat(undefined, {
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(value));

    if (kind === "task" && !editingTask) {
      const taskChange = proposal.mutations.find((change) => change.entityType === "task");
      const taskItem = taskChange?.after ?? taskChange?.before;
      const taskTitle = taskItem && "title" in taskItem ? taskItem.title : draftString(draft, "title", "New task");
      const estimateValue = Number(draftString(draft, "estimatedMinutes", ""));
      const selectedEstimate = Number.isFinite(estimateValue) && estimateValue > 0 ? estimateValue : null;

      return (
        <div className="sheet-backdrop" onMouseDown={(event: MouseEvent<HTMLDivElement>) => event.target === event.currentTarget && !busy && closeSheet()}>
          <section className={`add-sheet ${styles.quickTaskSheet}`} data-editor-kind="task" data-editor-stage="review" role="dialog" aria-modal="true" aria-labelledby="quick-task-title">
            <div className={styles.quickTaskHandle} aria-hidden="true" />
            <header className={styles.quickTaskHeader}>
              <div>
                <h2 id="quick-task-title">Add task</h2>
                <p>Review and confirm the details below.</p>
              </div>
              <button className={styles.quickTaskClose} type="button" onClick={closeSheet} aria-label="Close" disabled={busy}>
                <X aria-hidden="true" size={24} />
              </button>
            </header>

            <div className={styles.quickTaskBody}>
              <div className={styles.quickTaskPreview}>
                <span className={styles.quickTaskPreviewIcon}>
                  <CheckSquare2 aria-hidden="true" size={29} />
                </span>
                <div>
                  <small>New task</small>
                  <strong>{taskTitle}</strong>
                  <p>Will be added to your To Do list</p>
                </div>
              </div>

              {blocks.length > 0 && (
                <div className={styles.quickTaskSchedule} role="status">
                  <CalendarClock aria-hidden="true" size={19} />
                  <div>
                    <small>LifeOS also found time</small>
                    <strong>
                      {formatTime(blocks[0].start)}–{new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(blocks[0].end))}
                    </strong>
                    {blocks.length > 1 && <span>+ {blocks.length - 1} more block{blocks.length === 2 ? "" : "s"}</span>}
                  </div>
                </div>
              )}

              {warning && (
                <div className={styles.quickTaskNote} role="status">
                  LifeOS can add the task, but could not reserve time yet. {warning.detail}
                </div>
              )}

              <div className={styles.quickTaskQuestion}>
                <h3>How long will it take?</h3>
                <p>This helps us plan your day better.</p>
                <div className={styles.quickEstimateGrid} role="group" aria-label="Task duration">
                  {QUICK_ESTIMATES.map((minutes) => (
                    <button
                      key={minutes}
                      type="button"
                      data-selected={selectedEstimate === minutes}
                      onClick={() => void handleQuickTaskEstimate(minutes)}
                      disabled={busy}
                    >
                      <Clock3 aria-hidden="true" size={25} />
                      <span>{minutes === 60 ? "1 hr" : `${minutes} min`}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => { setProposal(null); setFormError(null); }}
                    disabled={busy}
                  >
                    <CircleDashed aria-hidden="true" size={25} />
                    <span>Custom</span>
                  </button>
                </div>
              </div>

              {proposal.status === "needs_clarification" && (
                <p className={styles.quickTaskHint} role="status">Choose a duration to continue.</p>
              )}
              {formError && <p className={styles.formError} role="alert">{formError}</p>}

              <div className={styles.quickTaskActions}>
                <button
                  type="button"
                  className={styles.quickTaskPrimary}
                  onClick={() => void handleApplyProposal()}
                  disabled={busy || proposal.status !== "ready_for_review"}
                >
                  {applying ? "Creating…" : submitting ? "Updating…" : "Create task"}
                </button>
                <button
                  type="button"
                  className={styles.quickTaskSecondary}
                  onClick={() => { setProposal(null); setFormError(null); }}
                  disabled={busy}
                >
                  <PencilLine aria-hidden="true" size={20} /> Edit details
                </button>
              </div>
            </div>
          </section>
        </div>
      );
    }

    return (
      <div className="sheet-backdrop" onMouseDown={(event: MouseEvent<HTMLDivElement>) => event.target === event.currentTarget && !busy && closeSheet()}>
        <section className="add-sheet" data-editor-kind={kind} data-editor-stage="review" role="dialog" aria-modal="true" aria-labelledby="proposal-sheet-title">
          <header className="sheet-header">
            <div>
              <p className="eyebrow">Review</p>
              <h2 id="proposal-sheet-title">Check this change</h2>
            </div>
            <button type="button" onClick={closeSheet} aria-label="Close" disabled={busy}>
              <X aria-hidden="true" size={21} />
            </button>
          </header>

          <div className={styles.proposalReview}>
            <div className={styles.proposalSafety}>
              <ShieldCheck aria-hidden="true" size={18} />
              <span>Nothing has changed yet. LifeOS will apply only what you see here.</span>
            </div>

            {proposal.mutations.map((change) => {
              const item = change.after ?? change.before;
              const action = change.before === null ? "New" : change.after === null ? "Delete" : "Update";
              return (
                <div className={styles.proposalTask} key={`${change.entityType}:${change.entityId}`}>
                  <span className={styles.proposalIcon}>
                    {change.entityType === "event"
                      ? <CalendarPlus aria-hidden="true" size={19} />
                      : <CheckSquare2 aria-hidden="true" size={19} />}
                  </span>
                  <div>
                    <small>{action} {change.entityType}</small>
                    <strong>{item && "title" in item ? item.title : "Scheduled work session"}</strong>
                    <p>{change.reason}</p>
                  </div>
                </div>
              );
            })}

            {blocks.map((block, index) => (
              <div className={styles.proposalSchedule} key={block.id}>
                <CalendarClock aria-hidden="true" size={18} />
                <div>
                  <small>Time LifeOS found {blocks.length > 1 ? `${index + 1} of ${blocks.length}` : ""}</small>
                  <strong>{formatTime(block.start)}–{new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(block.end))}</strong>
                  <p>{block.reason}</p>
                </div>
              </div>
            ))}

            {warning && (
              <div className={styles.proposalWarning} role="status">
                LifeOS can add the task, but it could not reserve time: {warning.detail}
              </div>
            )}

            {proposal.status === "needs_clarification" && (
              <div className={styles.proposalQuestions} role="status">
                <strong>One detail is still needed</strong>
                {proposal.clarifications.map((item) => <p key={item.id}>{item.question}</p>)}
              </div>
            )}

            {formError && <p className={styles.formError} role="alert">{formError}</p>}

            <div className="form-actions">
              <button
                type="button"
                className="button-secondary"
                onClick={() => { setProposal(null); setFormError(null); }}
                disabled={busy}
              >
                <ArrowLeft aria-hidden="true" size={15} /> Edit details
              </button>
              <span className={styles.spacer} />
              <button type="button" className="button-secondary" onClick={closeSheet} disabled={busy}>Cancel</button>
              {proposal.status === "ready_for_review" && (
                <button type="button" className="button-primary" onClick={() => void handleApplyProposal()} disabled={busy}>
                  {applying ? "Saving…" : kind === "event" ? "Save event" : "Save task"}
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <>
      <div className="sheet-backdrop" onMouseDown={(event: MouseEvent<HTMLDivElement>) => event.target === event.currentTarget && !busy && !deleteConfirmationOpen && closeSheet()}>
        <section className="add-sheet" data-editor-kind={kind} data-editor-stage="details" role="dialog" aria-modal="true" aria-labelledby="add-sheet-title">
          <header className="sheet-header">
            <div>
              <p className="eyebrow">{editing ? "Manage LifeOS item" : "Add to LifeOS"}</p>
              <h2 id="add-sheet-title">
                {editing ? `Edit ${kind}` : kind === "event" ? "New event" : "New task"}
              </h2>
            </div>
            <button type="button" onClick={closeSheet} aria-label="Close" disabled={busy || deleteConfirmationOpen}>
              <X aria-hidden="true" size={21} />
            </button>
          </header>

          {!editing && (
            <div className="kind-switch" aria-label="Item type">
              <button type="button" data-active={kind === "event"} onClick={() => selectKind("event")}>
                <CalendarPlus aria-hidden="true" size={17} /> Event
              </button>
              <button type="button" data-active={kind === "task"} onClick={() => selectKind("task")}>
                <CheckSquare2 aria-hidden="true" size={17} /> Task
              </button>
            </div>
          )}

          <form
            className="item-form"
            onSubmit={handleSubmit}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") event.currentTarget.requestSubmit();
            }}
            onChange={(event) => persistDraft(event.currentTarget)}
            noValidate
            key={`${kind}-${editing?.id ?? "new"}-${draftVersion}`}
          >
            <label className="field field-title">
              <span>Title</span>
              <input
                name="title"
                autoFocus
                required
                defaultValue={draftString(draft, "title", editing?.title ?? "")}
                placeholder={kind === "event" ? "Event title" : "Task title"}
              />
            </label>

            {kind === "event" ? (
              <>
                <div className="form-row form-row-three">
                  <label className="field">
                    <span>Date</span>
                    <input type="date" name="date" defaultValue={draftString(draft, "date", defaults.date)} required />
                  </label>
                  <label className="field">
                    <span>Starts</span>
                    <input type="time" name="start" defaultValue={draftString(draft, "start", defaults.start)} required />
                  </label>
                  <label className="field">
                    <span>Ends</span>
                    <input type="time" name="end" defaultValue={draftString(draft, "end", defaults.end)} required />
                  </label>
                </div>
              </>
            ) : (
              <div className="form-row form-row-three">
                <label className="field">
                  <span>Due</span>
                  <input
                    type="date"
                    name="due"
                    defaultValue={draftString(draft, "due", currentTask?.due ? toDateInputValue(new Date(currentTask.due)) : initialDate ? defaults.date : "")}
                  />
                </label>
                <label className="field">
                  <span>Estimate</span>
                  <select name="estimatedMinutes" defaultValue={draftString(draft, "estimatedMinutes", currentEstimate?.toString() ?? "")}>
                    <option value="">No estimate</option>
                    {estimateOptions.map((minutes) => (
                      <option key={minutes} value={minutes}>{minutes < 60 ? `${minutes} min` : `${minutes / 60} hour${minutes === 60 ? "" : "s"}`}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Priority</span>
                  <select name="priority" defaultValue={draftString(draft, "priority", currentTask?.priority ?? "normal")}>
                    <option value="low">Low</option>
                    <option value="normal">Normal</option>
                    <option value="high">High</option>
                  </select>
                </label>
              </div>
            )}

            {!editing && kind === "task" && (
              <label className={styles.planOption} data-task-plan="true">
                <input type="checkbox" name="planNow" defaultChecked={draftHas(draft, "planNow", true)} />
                <span>
                  <strong>Find time for this task</strong>
                  <small>LifeOS will show where it fits before saving anything.</small>
                </span>
              </label>
            )}

            <details className="item-options">
              <summary>More options</summary>
              <div className="item-options-content">
                {kind === "event" && (
                  <div className="form-row">
                    <label className="field">
                      <span>Repeats</span>
                      <select name="repeats" defaultValue={draftString(draft, "repeats", currentEvent?.recurrence ? "weekly" : "none")}>
                        <option value="none">Does not repeat</option>
                        <option value="weekly">Every week</option>
                      </select>
                    </label>
                    <label className="field">
                      <span>Category</span>
                      <select name="category" defaultValue={draftString(draft, "category", currentEvent?.category ?? "")}>
                        <option value="" aria-label="No category" />
                        <option>Class</option>
                        <option>Work</option>
                        <option>Appointment</option>
                        <option>Workout</option>
                        <option>Personal</option>
                        <option>Other</option>
                      </select>
                    </label>
                  </div>
                )}
                <fieldset className="scheduling-type">
                  <legend>How flexible is it?</legend>
                  {(["fixed", "flexible", "optional"] as SchedulingType[]).map((type) => (
                    <label key={type}>
                      <input
                        type="radio"
                        name="schedulingType"
                        value={type}
                        defaultChecked={selectedSchedulingType === type}
                      />
                      <span>
                        <i data-type={type} />
                        <strong>{type[0].toUpperCase() + type.slice(1)}</strong>
                        <small>{type === "fixed" ? "Cannot move" : type === "flexible" ? "Can shift" : "Skip if full"}</small>
                      </span>
                    </label>
                  ))}
                </fieldset>

                <label className="field">
                  <span>Notes <small>optional</small></span>
                  <textarea
                    name="notes"
                    rows={3}
                    defaultValue={draftString(draft, "notes", editing?.notes ?? "")}
                    placeholder="Anything LifeOS should remember about this?"
                  />
                </label>
              </div>
            </details>

            {formError && <p className={styles.formError} role="alert">{formError}</p>}

            <div className="form-actions">
              {editing && (onDeleteEvent || onDeleteTask) && (
                <button
                  className={styles.deleteButton}
                  type="button"
                  onClick={() => setDeleteConfirmationOpen(true)}
                  disabled={busy}
                >
                  <Trash2 aria-hidden="true" size={15} /> Delete
                </button>
              )}
              <span className={styles.spacer} />
              <button className="button-secondary" type="button" onClick={closeSheet} disabled={busy}>Cancel</button>
              <button className="button-primary" type="submit" disabled={busy}>
                {submitting ? "Checking…" : editing ? "Review update" : kind === "event" ? "Review event" : "Review task"}
              </button>
            </div>
          </form>
        </section>
      </div>

      <ConfirmActionSheet
        open={deleteConfirmationOpen}
        title={recurringDelete ? "Delete recurring event?" : `Delete ${kind}?`}
        message={recurringDelete
          ? `“${deleteLabel}” and all of its occurrences will be removed. This cannot be undone.`
          : `“${deleteLabel}” will be removed. This cannot be undone.`}
        confirmLabel={deleting ? "Deleting…" : `Delete ${kind}`}
        destructive
        pending={deleting}
        onCancel={() => setDeleteConfirmationOpen(false)}
        onConfirm={() => void handleDelete()}
      />
    </>
  );
}
