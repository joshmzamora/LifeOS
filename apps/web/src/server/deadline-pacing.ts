import { taskEffortSummary, type LifeOSSnapshot, type Task } from "@lifeos/core";
import type { SchedulerWindow } from "@lifeos/scheduler";

const MINIMUM_MEANINGFUL_SESSION_MINUTES = 25;

function localDayNumber(instant: number, timeZone: string): number {
  const values: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(instant))) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  return Math.floor(Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day),
  ) / 86_400_000);
}

function roundUpToFive(minutes: number): number {
  return Math.ceil(minutes / 5) * 5;
}

export interface DeadlinePacingDecision {
  taskId: string;
  remainingMinutes: number;
  daysIncludingToday: number;
  todayMinutes: number;
}

export function deadlinePacingDecision(
  task: Task,
  snapshot: Pick<LifeOSSnapshot, "workSessions">,
  window: SchedulerWindow,
  timeZone: string,
): DeadlinePacingDecision | null {
  if (!task.due || task.estimatedMinutes == null || task.completed) return null;
  const due = Date.parse(task.due);
  const windowStart = Date.parse(window.start);
  if (!Number.isFinite(due) || !Number.isFinite(windowStart) || due <= windowStart) return null;

  const effort = taskEffortSummary(task, snapshot.workSessions);
  const remainingMinutes = effort.remainingUnscheduledMinutes;
  if (remainingMinutes <= 0) {
    return {
      taskId: task.id,
      remainingMinutes: 0,
      daysIncludingToday: 1,
      todayMinutes: 0,
    };
  }

  const planDay = localDayNumber(windowStart, timeZone);
  const dueDay = localDayNumber(due, timeZone);
  const daysIncludingToday = Math.max(1, dueDay - planDay + 1);
  const evenShare = Math.ceil(remainingMinutes / daysIncludingToday);
  const minimum = remainingMinutes <= MINIMUM_MEANINGFUL_SESSION_MINUTES
    ? remainingMinutes
    : MINIMUM_MEANINGFUL_SESSION_MINUTES;
  const todayMinutes = Math.min(
    remainingMinutes,
    roundUpToFive(Math.max(minimum, evenShare)),
  );

  return {
    taskId: task.id,
    remainingMinutes,
    daysIncludingToday,
    todayMinutes,
  };
}

/**
 * Returns ephemeral task copies for a single-day planning request. The persisted task estimate
 * remains the full amount of work; only the amount exposed to today's deterministic allocator is
 * capped. As committed sessions accumulate, taskEffortSummary automatically lowers the remaining
 * work and the next day's pacing is recalculated from the new state.
 */
export function paceTasksForPlanning(
  snapshot: LifeOSSnapshot,
  window: SchedulerWindow,
  timeZone: string,
): Task[] {
  return snapshot.tasks
    .filter((task) => !task.completed)
    .map((task) => {
      const decision = deadlinePacingDecision(task, snapshot, window, timeZone);
      if (!decision || decision.todayMinutes <= 0) return task;
      const effort = taskEffortSummary(task, snapshot.workSessions);
      return {
        ...task,
        estimatedMinutes: effort.completedMinutes + effort.committedMinutes + decision.todayMinutes,
      };
    });
}
