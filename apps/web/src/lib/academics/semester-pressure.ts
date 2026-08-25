import type { AcademicCourse, CourseWorkItem } from "./course-model";

export type AcademicPressure = "light" | "steady" | "heavy" | "critical";

export interface SemesterWeekBucket {
  index: number;
  start: string;
  end: string;
  totalMinutes: number;
  itemCount: number;
  majorCount: number;
  pressure: AcademicPressure;
  items: Array<CourseWorkItem & { courseCode: string }>;
}

export interface SemesterPressureSummary {
  weeks: SemesterWeekBucket[];
  totalMinutes: number;
  openItems: number;
  majorItems: number;
  busiestWeekIndex: number | null;
  startNow: boolean;
  startNowReason?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function weekStart(date: Date): Date {
  const next = startOfDay(date);
  const mondayOffset = (next.getDay() + 6) % 7;
  next.setDate(next.getDate() - mondayOffset);
  return next;
}

function pressureFor(totalMinutes: number, majorCount: number): AcademicPressure {
  const weighted = totalMinutes + majorCount * 90;
  if (weighted >= 900) return "critical";
  if (weighted >= 600) return "heavy";
  if (weighted >= 240) return "steady";
  return "light";
}

function isMajor(item: CourseWorkItem): boolean {
  return item.kind === "exam" || item.kind === "project";
}

function estimatedMinutes(item: CourseWorkItem): number {
  return Number.isFinite(item.estimatedMinutes) ? Math.max(0, item.estimatedMinutes) : 0;
}

export function createSemesterPressureSummary(
  courses: AcademicCourse[],
  work: CourseWorkItem[],
  now = new Date(),
  weekCount = 4,
): SemesterPressureSummary {
  const courseCodes = new Map(courses.map((course) => [course.id, course.code]));
  const open = work
    .filter((item) => !item.completed && Number.isFinite(Date.parse(item.due)))
    .sort((a, b) => Date.parse(a.due) - Date.parse(b.due));
  const start = weekStart(now);
  const weeks = Array.from({ length: weekCount }, (_, index): SemesterWeekBucket => {
    const bucketStart = new Date(start.getTime() + index * 7 * DAY_MS);
    const bucketEnd = new Date(bucketStart.getTime() + 7 * DAY_MS);
    const items = open
      .filter((item) => {
        const due = Date.parse(item.due);
        return due >= bucketStart.getTime() && due < bucketEnd.getTime();
      })
      .map((item) => ({ ...item, courseCode: courseCodes.get(item.courseId) ?? "Course" }));
    const totalMinutes = items.reduce((sum, item) => sum + estimatedMinutes(item), 0);
    const majorCount = items.filter(isMajor).length;
    return {
      index,
      start: bucketStart.toISOString(),
      end: bucketEnd.toISOString(),
      totalMinutes,
      itemCount: items.length,
      majorCount,
      pressure: pressureFor(totalMinutes, majorCount),
      items,
    };
  });

  const busiest = weeks.reduce<SemesterWeekBucket | null>((current, week) => {
    if (!current) return week;
    const currentWeight = current.totalMinutes + current.majorCount * 90;
    const nextWeight = week.totalMinutes + week.majorCount * 90;
    return nextWeight > currentWeight ? week : current;
  }, null);
  const nextSevenDays = open.filter((item) => Date.parse(item.due) <= now.getTime() + 7 * DAY_MS);
  const nextSevenMinutes = nextSevenDays.reduce((sum, item) => sum + estimatedMinutes(item), 0);
  const upcomingMajor = open.find((item) => isMajor(item) && Date.parse(item.due) <= now.getTime() + 10 * DAY_MS);
  const upcomingMajorMinutes = upcomingMajor ? estimatedMinutes(upcomingMajor) : 0;
  const startNow = nextSevenMinutes >= 480 || Boolean(upcomingMajor && upcomingMajorMinutes >= 180);
  const startNowReason = nextSevenMinutes >= 480
    ? `${Math.round(nextSevenMinutes / 60)} hours of estimated academic work is due in the next 7 days.`
    : upcomingMajor && upcomingMajorMinutes >= 180
      ? `${courseCodes.get(upcomingMajor.courseId) ?? "A course"} has a ${upcomingMajor.kind} due within 10 days that needs about ${Math.round(upcomingMajorMinutes / 60)} hours.`
      : undefined;

  return {
    weeks,
    totalMinutes: open.reduce((sum, item) => sum + estimatedMinutes(item), 0),
    openItems: open.length,
    majorItems: open.filter(isMajor).length,
    busiestWeekIndex: busiest && (busiest.totalMinutes > 0 || busiest.majorCount > 0) ? busiest.index : null,
    startNow,
    startNowReason,
  };
}
