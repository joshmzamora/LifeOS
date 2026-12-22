"use client";

import type { ApplyLifeChangeProposalResponse, LifeChangeProposal } from "@lifeos/commands";
import type { Event, SchedulingType, Task, TaskPriority } from "@lifeos/core";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { NewEventInput, NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import {
  defaultEventTimes,
  localDateTime,
  taskDueFromDateInput,
  timeInputValue,
} from "@/lib/items/item-form-defaults";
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
import { ItemDetailsForm } from "./item-details-form";
import { ItemProposalReview } from "./item-proposal-review";
import { useManagedModalKeyboard } from "./use-managed-modal-keyboard";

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
  /** The other of Task and Event also holds text, which closing would clear too. */
  const [otherDraft, setOtherDraft] = useState(false);

  const isNew = !editing;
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
    setOtherDraft(false);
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
      setOtherDraft(isNew && readFormDraft(itemDraftStorageKey(kind === "event" ? "task" : "event")) !== null);
      setDraftVersion((current) => current + 1);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [draftKey, isNew, kind, open]);

  useManagedModalKeyboard({
    open,
    selector: '.add-sheet[data-editor-stage][role="dialog"]',
    stage: proposal ? "review" : `details-${kind}`,
    initialSelector: proposal ? undefined : 'input[name="title"]',
    suspended: deleteConfirmationOpen,
    onEscape: () => { if (!submitting && !deleting && !applying) closeSheet(); },
  });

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

  const currentTask = kind === "task" ? editingTask : null;
  const busy = submitting || deleting || applying;
  const deleteLabel = editing?.title ?? `this ${kind}`;
  const recurringDelete = Boolean(editingEvent?.recurrence);
  const fallbackSchedulingType = editing?.schedulingType ?? (kind === "event" ? "fixed" : "flexible");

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
    return (
      <ItemProposalReview
        proposal={proposal}
        kind={kind}
        editingTask={Boolean(editingTask)}
        busy={busy}
        applying={applying}
        submitting={submitting}
        formError={formError}
        draft={draft}
        onClose={closeSheet}
        onEditDetails={() => {
          setProposal(null);
          setFormError(null);
        }}
        onApply={() => void handleApplyProposal()}
        onQuickEstimate={(minutes) => void handleQuickTaskEstimate(minutes)}
      />
    );
  }

  return (
    <>
      <ItemDetailsForm
        kind={kind}
        editingEvent={editingEvent}
        editingTask={editingTask}
        initialDate={initialDate}
        defaults={defaults}
        draft={draft}
        hasText={draft !== null || otherDraft}
        draftVersion={draftVersion}
        fallbackSchedulingType={fallbackSchedulingType}
        busy={busy}
        deleteConfirmationOpen={deleteConfirmationOpen}
        formError={formError}
        submitting={submitting}
        canDelete={Boolean(onDeleteEvent || onDeleteTask)}
        onClose={closeSheet}
        onSelectKind={selectKind}
        onPersistDraft={persistDraft}
        onSubmit={handleSubmit}
        onRequestDelete={() => setDeleteConfirmationOpen(true)}
      />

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
