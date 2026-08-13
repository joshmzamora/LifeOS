export type CourseWorkKind = "assignment" | "exam" | "project" | "reading" | "lab" | "study";

export interface CourseMeeting {
  id: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  location?: string;
}

export interface CourseWorkItem {
  id: string;
  courseId: string;
  title: string;
  kind: CourseWorkKind;
  due: string;
  estimatedMinutes: number;
  difficulty?: 1 | 2 | 3 | 4 | 5;
  priority?: "low" | "medium" | "high" | "critical";
  completed?: boolean;
  lifeosTaskId?: string;
}

export interface AcademicCourse {
  id: string;
  code: string;
  title: string;
  institution: string;
  term: string;
  professor?: string;
  asynchronous?: boolean;
  meetings: CourseMeeting[];
  resourceLinks?: Array<{ label: string; url: string }>;
}

export interface CourseLoadSummary {
  courseId: string;
  remainingMinutes: number;
  urgentMinutes: number;
  overdueCount: number;
  nextDeadline?: string;
}

export function summarizeCourseLoad(
  courseId: string,
  work: CourseWorkItem[],
  now = new Date(),
): CourseLoadSummary {
  const open = work.filter((item) => item.courseId === courseId && !item.completed);
  const urgentCutoff = now.getTime() + 72 * 60 * 60 * 1000;
  const dueTimes = open
    .map((item) => ({ item, time: new Date(item.due).getTime() }))
    .filter(({ time }) => Number.isFinite(time))
    .sort((a, b) => a.time - b.time);

  return {
    courseId,
    remainingMinutes: open.reduce((sum, item) => sum + Math.max(0, item.estimatedMinutes), 0),
    urgentMinutes: dueTimes
      .filter(({ time }) => time <= urgentCutoff)
      .reduce((sum, { item }) => sum + Math.max(0, item.estimatedMinutes), 0),
    overdueCount: dueTimes.filter(({ time }) => time < now.getTime()).length,
    nextDeadline: dueTimes[0]?.item.due,
  };
}

export function recommendedDailyMinutes(
  item: CourseWorkItem,
  now = new Date(),
  minimumSessionMinutes = 25,
): number {
  if (item.completed || item.estimatedMinutes <= 0) return 0;
  const due = new Date(item.due).getTime();
  if (!Number.isFinite(due) || due <= now.getTime()) return item.estimatedMinutes;
  const days = Math.max(1, Math.ceil((due - now.getTime()) / (24 * 60 * 60 * 1000)));
  return Math.min(item.estimatedMinutes, Math.max(minimumSessionMinutes, Math.ceil(item.estimatedMinutes / days)));
}
