export type TrackerType = "done" | "number" | "time" | "lastDone";

export type Tracker = {
  id: string;
  name: string;
  category: string;
  type: TrackerType;
  unit?: string;
  goal?: number;
  intervalDays?: number;
  scheduleDays?: number[];
  scheduleDaysOfMonth?: number[];
  createdAt?: string;
  logs: Record<string, number>;
  lastDone?: string;
  custom?: boolean;
};

export type TrackerState = { trackers: Tracker[]; setupComplete: boolean; version: 2 };
export type StudyState = Record<string, Record<string, number>>;

export type DueState = {
  kind: "not-due" | "due-today" | "overdue";
  label: string;
  urgency: number;
};

export type Course = {
  id: string;
  code: string;
  name: string;
};

export type ClassMeeting = {
  courseId: string;
  day: number;
  start: string;
  end: string;
  location: string;
  label?: string;
};

export const COURSES: Course[] = [
  { id: "ecs1210", code: "ECS 1210", name: "Foundations of Engineering and CS I" },
  { id: "lit1311", code: "LIT 1311", name: "Introduction to Literary Studies" },
  { id: "entp4v00", code: "ENTP 4V00", name: "Innovation & Entrepreneurship Scholars I" },
  { id: "engr2300", code: "ENGR 2300", name: "Linear Algebra for Engineers" },
  { id: "phys2325", code: "PHYS 2325", name: "Mechanics" },
  { id: "ecs1100", code: "ECS 1100", name: "Introduction to Engineering and CS" },
  { id: "phys2125", code: "PHYS 2125", name: "Physics Laboratory I" },
  { id: "hons3199", code: "HONS 3199", name: "Honors College" },
  { id: "math2415", code: "MATH 2415", name: "Calculus III" },
];

export const CLASS_MEETINGS: ClassMeeting[] = [
  { courseId: "ecs1210", day: 1, start: "10:00 AM", end: "11:15 AM", location: "ECSS 2.303" },
  { courseId: "ecs1210", day: 3, start: "10:00 AM", end: "11:15 AM", location: "ECSS 2.303" },
  { courseId: "lit1311", day: 1, start: "2:30 PM", end: "3:45 PM", location: "Online" },
  { courseId: "lit1311", day: 3, start: "2:30 PM", end: "3:45 PM", location: "Online" },
  { courseId: "entp4v00", day: 1, start: "5:00 PM", end: "5:50 PM", location: "JSOM 2.804" },
  { courseId: "engr2300", day: 2, start: "8:30 AM", end: "9:45 AM", location: "ECSN 2.126" },
  { courseId: "engr2300", day: 4, start: "8:30 AM", end: "9:45 AM", location: "ECSN 2.126" },
  { courseId: "phys2325", day: 2, start: "2:30 PM", end: "3:45 PM", location: "SCI 1.220" },
  { courseId: "phys2325", day: 4, start: "2:30 PM", end: "3:45 PM", location: "SCI 1.220" },
  { courseId: "engr2300", day: 2, start: "7:00 PM", end: "7:50 PM", location: "ECSN 2.126", label: "Evening meeting" },
  { courseId: "ecs1100", day: 3, start: "5:30 PM", end: "6:45 PM", location: "ECSW 3.315" },
  { courseId: "phys2125", day: 4, start: "7:00 PM", end: "9:45 PM", location: "SCI 1.119" },
  { courseId: "hons3199", day: 5, start: "11:00 AM", end: "11:50 AM", location: "JO 3.536" },
  { courseId: "phys2325", day: 5, start: "3:30 PM", end: "4:20 PM", location: "SCI 1.210", label: "Friday meeting" },
];

export const DEFAULT_TRACKERS: Tracker[] = [
  { id: "gym", name: "Gym", category: "Health", type: "done", logs: {} },
  { id: "water", name: "Water", category: "Health", type: "number", unit: "cups", goal: 8, logs: {} },
  { id: "sleep", name: "Sleep", category: "Health", type: "time", unit: "hr", goal: 8, logs: {} },
  { id: "weight", name: "Weight", category: "Health", type: "number", unit: "lb", logs: {} },
  { id: "shower", name: "Shower", category: "Hygiene", type: "done", logs: {} },
  { id: "brush", name: "Brush teeth", category: "Hygiene", type: "number", unit: "x", goal: 2, logs: {} },
  { id: "floss", name: "Floss", category: "Hygiene", type: "done", logs: {} },
  { id: "skincare", name: "Skincare", category: "Hygiene", type: "done", logs: {} },
  { id: "laundry", name: "Laundry", category: "Room", type: "lastDone", intervalDays: 7, scheduleDays: [6], logs: {} },
  { id: "trash", name: "Take out trash", category: "Room", type: "lastDone", intervalDays: 3, scheduleDays: [1, 4], logs: {} },
  { id: "dishes", name: "Dishes", category: "Room", type: "lastDone", intervalDays: 1, scheduleDays: [0, 1, 2, 3, 4, 5, 6], logs: {} },
  { id: "clean-room", name: "Clean room", category: "Room", type: "lastDone", intervalDays: 7, scheduleDays: [0], logs: {} },
  { id: "sheets", name: "Wash sheets", category: "Room", type: "lastDone", intervalDays: 14, scheduleDays: [6], logs: {} },
  { id: "towels", name: "Wash towels", category: "Room", type: "lastDone", intervalDays: 7, scheduleDays: [3], logs: {} },
  { id: "bathroom", name: "Clean bathroom", category: "Room", type: "lastDone", intervalDays: 7, scheduleDays: [0], logs: {} },
  { id: "notes", name: "Review notes", category: "School", type: "done", logs: {} },
  { id: "bag", name: "Pack bag", category: "School", type: "done", logs: {} },
  { id: "meals", name: "Meals", category: "Food", type: "number", unit: "meals", goal: 3, logs: {} },
  { id: "groceries", name: "Groceries", category: "Food", type: "lastDone", intervalDays: 7, scheduleDays: [6], logs: {} },
  { id: "bottle", name: "Clean water bottle", category: "Food", type: "lastDone", intervalDays: 3, scheduleDays: [1, 4], logs: {} },
  { id: "devices", name: "Charge devices", category: "Maintenance", type: "done", logs: {} },
  { id: "desk", name: "Clean desk", category: "Maintenance", type: "lastDone", intervalDays: 4, scheduleDays: [2, 6], logs: {} },
  { id: "toiletries", name: "Restock toiletries", category: "Maintenance", type: "lastDone", intervalDays: 30, scheduleDaysOfMonth: [1], logs: {} },
  { id: "call-home", name: "Call home", category: "Life", type: "lastDone", intervalDays: 7, scheduleDays: [0], logs: {} },
  { id: "reading", name: "Read", category: "Life", type: "time", unit: "hr", goal: 0.5, logs: {} },
];

export const STARTER_TRACKER_IDS = ["gym", "water", "sleep", "brush", "meals"];

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function trackerDayKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function cloneTrackerTemplates(ids: string[]): Tracker[] {
  const selected = new Set(ids);
  return DEFAULT_TRACKERS
    .filter((tracker) => selected.has(tracker.id))
    .map((tracker) => ({ ...tracker, logs: {} }));
}

function daysSince(value?: string): number | null {
  if (!value) return null;
  const then = new Date(`${value}T12:00:00`);
  const today = new Date(`${trackerDayKey()}T12:00:00`);
  if (!Number.isFinite(then.getTime())) return null;
  return Math.max(0, Math.floor((today.getTime() - then.getTime()) / 86_400_000));
}

export function hasTrackerLog(tracker: Tracker, date: string): boolean {
  return Object.prototype.hasOwnProperty.call(tracker.logs, date);
}

function addTrackerDays(value: string, amount: number): Date | null {
  const date = new Date(`${value}T12:00:00`);
  if (!Number.isFinite(date.getTime())) return null;
  date.setDate(date.getDate() + amount);
  return date;
}

function dayDifference(later: Date, earlier: Date): number {
  const laterNoon = new Date(later.getFullYear(), later.getMonth(), later.getDate(), 12);
  const earlierNoon = new Date(earlier.getFullYear(), earlier.getMonth(), earlier.getDate(), 12);
  return Math.round((laterNoon.getTime() - earlierNoon.getTime()) / 86_400_000);
}

function scheduledLabel(tracker: Tracker, date: Date): string {
  if (tracker.scheduleDaysOfMonth?.length) {
    const target = tracker.scheduleDaysOfMonth[0];
    return `Scheduled monthly · day ${target}`;
  }
  if (tracker.scheduleDays?.length) {
    let nearest = tracker.scheduleDays[0];
    let nearestDistance = 8;
    for (const day of tracker.scheduleDays) {
      const distance = (day - date.getDay() + 7) % 7;
      if (distance < nearestDistance) {
        nearest = day;
        nearestDistance = distance;
      }
    }
    return nearestDistance === 1 ? "Due tomorrow" : `Scheduled ${DAY_NAMES[nearest]}`;
  }
  return "Set a first completion";
}

export function recurringDueState(tracker: Tracker, date = new Date()): DueState {
  const today = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  const interval = Math.max(1, tracker.intervalDays ?? 1);
  const anchor = tracker.lastDone ?? tracker.createdAt;
  if (anchor) {
    const due = addTrackerDays(anchor, interval);
    if (due) {
      const difference = dayDifference(today, due);
      if (difference > 0) return { kind: "overdue", label: `${difference}d overdue`, urgency: 200 + difference };
      if (difference === 0) return { kind: "due-today", label: "Due today", urgency: 150 };
      const remaining = Math.abs(difference);
      return { kind: "not-due", label: remaining === 1 ? "Due tomorrow" : `Due in ${remaining}d`, urgency: 0 };
    }
  }

  const scheduledToday = tracker.scheduleDays?.includes(today.getDay())
    || tracker.scheduleDaysOfMonth?.includes(today.getDate());
  if (scheduledToday) return { kind: "due-today", label: "Due today", urgency: 140 };
  return { kind: "not-due", label: scheduledLabel(tracker, today), urgency: 0 };
}

export function formatTrackerNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, "");
}

export function trackerValue(tracker: Tracker, today: string): number {
  return tracker.logs[today] ?? 0;
}

/** Keep an existing last-completion baseline recoverable when Done is tapped again. */
export function completeTrackerOnDay(tracker: Tracker, today: string): Tracker {
  const previousCompletion = tracker.lastDone && tracker.lastDone !== today
    ? { [tracker.lastDone]: 1 } : {};
  return {
    ...tracker,
    lastDone: today,
    logs: { ...previousCompletion, ...tracker.logs, [today]: 1 },
  };
}

/** Clearing a day also restores the latest earlier recurring completion. */
export function clearTrackerDay(tracker: Tracker, today: string): Tracker {
  if (!(today in tracker.logs)) return tracker;
  const logs = { ...tracker.logs };
  delete logs[today];
  if (tracker.lastDone !== today) return { ...tracker, logs };
  const priorDates = Object.keys(logs)
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && date < today && logs[date] > 0)
    .sort();
  return { ...tracker, logs, lastDone: priorDates[priorDates.length - 1] };
}

export function trackerNeedsAttention(tracker: Tracker, today: string): boolean {
  if (tracker.type === "lastDone") {
    if (!(tracker.lastDone ?? tracker.createdAt)) return false;
    return recurringDueState(tracker).kind !== "not-due";
  }
  if (tracker.type === "done") return trackerValue(tracker, today) < 1;
  return tracker.goal !== undefined && trackerValue(tracker, today) < tracker.goal;
}

export function lastDoneLabel(tracker: Tracker): string {
  const age = daysSince(tracker.lastDone);
  if (age === null) return "Not logged yet";
  if (age === 0) return "Today";
  if (age === 1) return "Yesterday";
  return `${age} days ago`;
}

export function dueLabel(tracker: Tracker): string {
  if (!(tracker.lastDone ?? tracker.createdAt)) return "Set a baseline";
  return recurringDueState(tracker).label;
}

export function isDailyTarget(tracker: Tracker): boolean {
  return tracker.type === "done"
    || ((tracker.type === "number" || tracker.type === "time") && tracker.goal !== undefined && tracker.goal > 0);
}

export function targetProgress(tracker: Tracker, date: string): number {
  const value = trackerValue(tracker, date);
  if (tracker.type === "done" || tracker.type === "lastDone") return value >= 1 ? 1 : 0;
  if ((tracker.type === "number" || tracker.type === "time") && tracker.goal && tracker.goal > 0) {
    return Math.min(1, value / tracker.goal);
  }
  return 0;
}

export function courseById(id: string): Course | undefined {
  return COURSES.find((course) => course.id === id);
}
