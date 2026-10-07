import type { LifeOSSnapshot, SchedulingType, WorkSessionStatus } from "@lifeos/core";
import { expandEvents, isSameLocalDay, localDayTimestamp } from "@/lib/dates/calendar";
import { sameCourse, taskClassTitle } from "@/lib/planning/week-view-presentation";

export type CalendarEventEntry = {
  kind: "event";
  key: string;
  title: string;
  start: Date;
  end: Date;
  schedulingType: SchedulingType;
  eventId: string;
  category: string;
  notes?: string;
  recurring: boolean;
};

export type WeekEntry =
  | CalendarEventEntry
  | {
      kind: "work";
      key: string;
      title: string;
      start: Date;
      end: Date;
      schedulingType: SchedulingType;
      status: WorkSessionStatus;
      taskId: string;
    };

export function isSleepTargetEvent(title: string): boolean {
  return /^sleep\s*[·•-]\s*target$/i.test(title.trim());
}

export function calendarCategory(category: string): string {
  if (/class|academic|lecture|school|course/i.test(category)) return "class";
  if (/work|job|study/i.test(category)) return "work";
  if (/chore|clean|roommate/i.test(category)) return "chores";
  return "personal";
}

export function isClassEvent(entry: CalendarEventEntry): boolean {
  return calendarCategory(entry.category) === "class"
    || /^[A-Z]{2,6}\s+\d[A-Z0-9]{2,3}\b/.test(entry.title.trim());
}

export function buildRangeEntries(
  data: LifeOSSnapshot,
  calendarEvents: LifeOSSnapshot["events"],
  days: Date[],
  rangeEnd: Date,
): { entriesByDay: WeekEntry[][]; sessions: LifeOSSnapshot["workSessions"] } {
  if (days.length === 0) return { entriesByDay: [], sessions: [] };

  const rangeStart = days[0];
  const occurrences = expandEvents(calendarEvents, rangeStart, rangeEnd);
  const tasksById = new Map(data.tasks.map((task) => [task.id, task]));
  const sessions = data.workSessions.filter((session) =>
    session.status !== "cancelled"
    && Date.parse(session.plannedStart) < rangeEnd.getTime()
    && Date.parse(session.plannedEnd) > rangeStart.getTime());

  const entriesByDay = days.map((day) => {
    const events = occurrences
      .filter((item) => isSameLocalDay(item.start, day))
      .map((item): CalendarEventEntry => ({
        kind: "event",
        key: item.occurrenceId,
        title: item.title,
        start: item.start,
        end: item.end,
        schedulingType: item.schedulingType,
        eventId: item.eventId,
        category: item.category,
        notes: item.notes,
        recurring: Boolean(item.recurrence),
      }));

    const work = sessions
      .filter((session) => isSameLocalDay(new Date(session.plannedStart), day))
      .map((session): WeekEntry => ({
        kind: "work",
        key: session.id,
        title: tasksById.get(session.taskId)?.title ?? "Task work session",
        start: new Date(session.plannedStart),
        end: new Date(session.plannedEnd),
        schedulingType: tasksById.get(session.taskId)?.schedulingType ?? "flexible",
        status: session.status,
        taskId: session.taskId,
      }));

    return [...events, ...work].sort((left, right) =>
      left.start.getTime() - right.start.getTime()
      || left.end.getTime() - right.end.getTime()
      || left.key.localeCompare(right.key));
  });

  return { entriesByDay, sessions };
}

export function buildClassTaskAssignments(
  tasks: LifeOSSnapshot["tasks"],
  classEntries: CalendarEventEntry[],
  days: Date[],
): {
  classTasksByEntry: Map<string, LifeOSSnapshot["tasks"][number][]>;
  attachedClassTaskIds: Set<string>;
} {
  const classTasksByEntry = new Map<string, LifeOSSnapshot["tasks"][number][]>();
  const attachedClassTaskIds = new Set<string>();
  if (days.length === 0) return { classTasksByEntry, attachedClassTaskIds };

  const weekStartDay = localDayTimestamp(days[0]);
  const weekEndDay = localDayTimestamp(days[days.length - 1]);

  for (const task of tasks) {
    if (task.completed) continue;
    const linkedClass = taskClassTitle(task);
    if (!linkedClass) continue;

    const candidates = classEntries.filter((entry) => sameCourse(linkedClass, entry.title));
    if (candidates.length === 0) continue;

    const due = task.due && Number.isFinite(Date.parse(task.due))
      ? new Date(task.due)
      : candidates[0].start;
    const dueDay = localDayTimestamp(due);
    if (task.due && (dueDay < weekStartDay || dueDay > weekEndDay)) continue;

    const chosen = [...candidates].sort((left, right) => {
      const leftDay = localDayTimestamp(left.start);
      const rightDay = localDayTimestamp(right.start);
      const distance = Math.abs(leftDay - dueDay) - Math.abs(rightDay - dueDay);
      if (distance !== 0) return distance;

      const leftBefore = leftDay <= dueDay ? 0 : 1;
      const rightBefore = rightDay <= dueDay ? 0 : 1;
      if (leftBefore !== rightBefore) return leftBefore - rightBefore;
      return left.start.getTime() - right.start.getTime();
    })[0];

    classTasksByEntry.set(chosen.key, [...(classTasksByEntry.get(chosen.key) ?? []), task]);
    attachedClassTaskIds.add(task.id);
  }

  for (const tasksForClass of classTasksByEntry.values()) {
    tasksForClass.sort((left, right) => {
      const leftDue = left.due ? Date.parse(left.due) : Number.POSITIVE_INFINITY;
      const rightDue = right.due ? Date.parse(right.due) : Number.POSITIVE_INFINITY;
      if (leftDue !== rightDue) return leftDue - rightDue;
      return left.title.localeCompare(right.title);
    });
  }

  return { classTasksByEntry, attachedClassTaskIds };
}

export function sortOpenCalendarTasks(
  tasks: LifeOSSnapshot["tasks"],
): LifeOSSnapshot["tasks"] {
  return tasks
    .filter((task) => !task.completed)
    .sort((left, right) => {
      const leftDue = left.due ? Date.parse(left.due) : Number.POSITIVE_INFINITY;
      const rightDue = right.due ? Date.parse(right.due) : Number.POSITIVE_INFINITY;
      if (leftDue !== rightDue) return leftDue - rightDue;
      if (left.priority !== right.priority) {
        return left.priority === "high" ? -1 : right.priority === "high" ? 1 : 0;
      }
      return left.title.localeCompare(right.title);
    });
}
