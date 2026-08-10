"use client";

import type {
  ApplyLifeChangeProposalResponse,
  AtomicLifeOSIntent,
  LifeChangeProposal,
  LifeOSCommand,
  UndoChangeSetResponse,
} from "@lifeos/commands";
import type { EntityType, LifeOSSnapshot } from "@lifeos/core";
import type { SchedulerWindow } from "@lifeos/scheduler";
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  requestApplyLifeChangeProposal,
  requestManualProposal,
  requestLifeChangeProposal,
  requestTaskProposal,
  requestUndoChangeSet,
} from "@/lib/commands/life-change-client";
import type { EventInput, TaskInput } from "@/lib/items/item-operations";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import { planningRulesForPreferences } from "@/lib/preferences/preferences";
import { planningWindowForDate } from "@/lib/planning/plan-preview-client";
import type { RoutineInput } from "@/lib/routines/routine-operations";
import { WorkerLifeOSRepository } from "@/lib/storage/worker-repository";

interface LifeOSStore {
  data: LifeOSSnapshot;
  loading: boolean;
  error: string | null;
  refresh(): Promise<LifeOSSnapshot | undefined>;
  proposeEvent(input: NewEventInput, eventId?: string): Promise<LifeChangeProposal>;
  proposeCommand(command: LifeOSCommand): Promise<LifeChangeProposal>;
  proposeTask(
    input: NewTaskInput,
    requestedOutcome: "capture" | "capture_and_schedule",
    selectedDate: Date,
    preferences: LifeOSPreferences,
  ): Promise<LifeChangeProposal>;
  proposeTaskUpdate(id: string, input: NewTaskInput): Promise<LifeChangeProposal>;
  proposeRoutine(input: NewRoutineInput, routineId?: string): Promise<LifeChangeProposal>;
  proposeReplan(date: Date, preferences: LifeOSPreferences, notBefore?: string): Promise<LifeChangeProposal>;
  applyLifeChangeProposal(proposalId: string): Promise<ApplyLifeChangeProposalResponse>;
  undoChangeSet(changeSetId: string): Promise<UndoChangeSetResponse>;
  deleteEvent(id: string): Promise<void>;
  deleteTask(id: string): Promise<void>;
  startWorkSession(id: string): Promise<void>;
  completeWorkSession(id: string): Promise<void>;
  skipWorkSession(id: string): Promise<void>;
  proposeDeferWorkSession(
    id: string,
    window: SchedulerWindow,
    preferences: LifeOSPreferences,
    notBefore?: string,
  ): Promise<LifeChangeProposal>;
  toggleTask(id: string): Promise<void>;
  setRoutineActive(id: string, active: boolean): Promise<void>;
  deleteRoutine(id: string): Promise<void>;
}

export type NewEventInput = EventInput;
export type NewTaskInput = TaskInput;
export type NewRoutineInput = RoutineInput;

export function useLifeOSStore(): LifeOSStore {
  const repository = useRef<WorkerLifeOSRepository | null>(null);
  const [data, setData] = useState<LifeOSSnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!repository.current) return EMPTY_SNAPSHOT;
    try {
      const snapshot = await repository.current.getSnapshot();
      setData(snapshot);
      setError(null);
      return snapshot;
    } catch {
      setError("Your schedule could not be opened. Check the Worker connection.");
      return undefined;
    }
  }, []);

  useEffect(() => {
    repository.current = new WorkerLifeOSRepository();
    refresh().finally(() => setLoading(false));
  }, [refresh]);

  const proposeEvent = useCallback((input: NewEventInput, eventId?: string) => {
    const intent: AtomicLifeOSIntent = eventId
      ? { kind: "update_event", eventId, patch: input }
      : { kind: "create_event", event: input };
    return requestManualProposal(
      intent,
      eventId ? `Update “${input.title}”.` : `Add “${input.title}” to the calendar.`,
    );
  }, []);

  const proposeCommand = useCallback((command: LifeOSCommand) => requestLifeChangeProposal(command), []);

  const proposeTask = useCallback((
    input: NewTaskInput,
    requestedOutcome: "capture" | "capture_and_schedule",
    selectedDate: Date,
    preferences: LifeOSPreferences,
  ) => requestTaskProposal(input, requestedOutcome, selectedDate, preferences), []);

  const proposeTaskUpdate = useCallback((id: string, input: NewTaskInput) =>
    requestManualProposal(
      { kind: "update_task", taskId: id, patch: input },
      `Update “${input.title}”.`,
    ), []);

  const proposeRoutine = useCallback((input: NewRoutineInput, routineId?: string) =>
    requestManualProposal(
      routineId
        ? { kind: "update_routine", routineId, patch: input }
        : { kind: "create_routine", routine: input },
      routineId ? `Update routine “${input.title}”.` : `Add routine “${input.title}”.`,
    ), []);

  const proposeReplan = useCallback((date: Date, preferences: LifeOSPreferences, notBefore?: string) => {
    const window = planningWindowForDate(date);
    if (notBefore && Date.parse(notBefore) > Date.parse(window.start)) window.start = notBefore;
    return requestManualProposal(
      {
        kind: "replan_schedule",
        window,
        rules: planningRulesForPreferences(preferences),
      },
      `Replan ${date.toLocaleDateString(undefined, { month: "long", day: "numeric" })}.`,
    );
  }, []);

  const applyLifeChangeProposal = useCallback(async (proposalId: string) => {
    const result = await requestApplyLifeChangeProposal(proposalId);
    await refresh();
    return result;
  }, [refresh]);

  const undoChangeSet = useCallback(async (changeSetId: string) => {
    const result = await requestUndoChangeSet(changeSetId);
    await refresh();
    return result;
  }, [refresh]);

  const executeRoutineMutation = useCallback(async (
    intent: AtomicLifeOSIntent,
    summary: string,
  ) => {
    const proposal = await requestManualProposal(intent, summary);
    await requestApplyLifeChangeProposal(proposal.id);
    await refresh();
  }, [refresh]);

  const deleteEntity = useCallback(async (entityType: EntityType, id: string) => {
    await executeRoutineMutation(
      { kind: "delete_entity", entityType, entityId: id },
      `Delete this ${entityType}.`,
    );
  }, [executeRoutineMutation]);

  const deleteEvent = useCallback((id: string) => deleteEntity("event", id), [deleteEntity]);
  const deleteTask = useCallback((id: string) => deleteEntity("task", id), [deleteEntity]);
  const deleteRoutine = useCallback((id: string) => deleteEntity("routine", id), [deleteEntity]);

  const startWorkSession = useCallback((id: string) => executeRoutineMutation(
    { kind: "start_work_session", workSessionId: id },
    "Start this work session now.",
  ), [executeRoutineMutation]);

  const completeWorkSession = useCallback((id: string) => executeRoutineMutation(
    { kind: "complete_work_session", workSessionId: id },
    "Complete this work session.",
  ), [executeRoutineMutation]);

  const skipWorkSession = useCallback((id: string) => executeRoutineMutation(
    { kind: "skip_work_session", workSessionId: id },
    "Skip this work session.",
  ), [executeRoutineMutation]);

  const proposeDeferWorkSession = useCallback((
    id: string,
    window: SchedulerWindow,
    preferences: LifeOSPreferences,
    notBefore?: string,
  ) => requestManualProposal(
    {
      kind: "defer_work_session",
      workSessionId: id,
      window,
      rules: planningRulesForPreferences(preferences),
      ...(notBefore ? { notBefore } : {}),
    },
    "Move this work session to a valid later time.",
  ), []);

  const toggleTask = useCallback((id: string) => {
    const task = data.tasks.find((item) => item.id === id);
    if (!task) return Promise.resolve();
    return executeRoutineMutation(
      { kind: "set_task_status", taskId: id, status: task.completed ? "open" : "completed" },
      task.completed ? "Reopen this task." : "Complete this task.",
    );
  }, [data.tasks, executeRoutineMutation]);

  const setRoutineActive = useCallback((id: string, active: boolean) => executeRoutineMutation(
    { kind: "set_routine_active", routineId: id, active },
    active ? "Activate this routine." : "Pause this routine.",
  ), [executeRoutineMutation]);

  return {
    data,
    loading,
    error,
    refresh,
    proposeEvent,
    proposeCommand,
    proposeTask,
    proposeTaskUpdate,
    proposeRoutine,
    proposeReplan,
    applyLifeChangeProposal,
    undoChangeSet,
    deleteEvent,
    deleteTask,
    startWorkSession,
    completeWorkSession,
    skipWorkSession,
    proposeDeferWorkSession,
    toggleTask,
    setRoutineActive,
    deleteRoutine,
  };
}
