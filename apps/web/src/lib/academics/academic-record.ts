import type { AcademicCourse, CourseWorkItem } from "./course-model";

export interface AcademicSection {
  id: string;
  courseId: string;
  sectionCode: string;
  professor?: string;
  location?: string;
  meetingIds: string[];
}

export interface SyllabusMilestone {
  id: string;
  courseId: string;
  title: string;
  at: string;
  kind: "exam" | "assignment" | "project" | "lab" | "reading" | "other";
  sourceLabel?: string;
  sourceUrl?: string;
}

export interface GradeEntry {
  id: string;
  courseId: string;
  title: string;
  earnedPoints?: number;
  possiblePoints?: number;
  percent?: number;
  weight?: number;
  postedAt?: string;
}

export interface AcademicRecord {
  version: 1;
  courses: AcademicCourse[];
  sections: AcademicSection[];
  work: CourseWorkItem[];
  syllabus: SyllabusMilestone[];
  grades: GradeEntry[];
}

export interface CourseGradeSummary {
  courseId: string;
  gradedItems: number;
  weightedPercent?: number;
  pointsPercent?: number;
}

export const EMPTY_ACADEMIC_RECORD: AcademicRecord = {
  version: 1,
  courses: [],
  sections: [],
  work: [],
  syllabus: [],
  grades: [],
};

function finite(value: number | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function summarizeCourseGrade(courseId: string, grades: GradeEntry[]): CourseGradeSummary {
  const entries = grades.filter((grade) => grade.courseId === courseId);
  let weightedNumerator = 0;
  let weightedDenominator = 0;
  let earnedPoints = 0;
  let possiblePoints = 0;

  for (const entry of entries) {
    const percent = finite(entry.percent)
      ? entry.percent
      : finite(entry.earnedPoints) && finite(entry.possiblePoints) && entry.possiblePoints > 0
        ? entry.earnedPoints / entry.possiblePoints * 100
        : undefined;
    if (percent !== undefined && finite(entry.weight) && entry.weight > 0) {
      weightedNumerator += percent * entry.weight;
      weightedDenominator += entry.weight;
    }
    if (finite(entry.earnedPoints) && finite(entry.possiblePoints) && entry.possiblePoints > 0) {
      earnedPoints += entry.earnedPoints;
      possiblePoints += entry.possiblePoints;
    }
  }

  return {
    courseId,
    gradedItems: entries.length,
    weightedPercent: weightedDenominator > 0
      ? Math.round(weightedNumerator / weightedDenominator * 10) / 10
      : undefined,
    pointsPercent: possiblePoints > 0
      ? Math.round(earnedPoints / possiblePoints * 1_000) / 10
      : undefined,
  };
}

export function syllabusToWorkItems(
  milestones: SyllabusMilestone[],
  defaultEstimateMinutes = 60,
): CourseWorkItem[] {
  return milestones
    .filter((milestone) => milestone.kind !== "other")
    .map((milestone) => ({
      id: `syllabus:${milestone.id}`,
      courseId: milestone.courseId,
      title: milestone.title,
      kind: milestone.kind === "assignment" || milestone.kind === "exam" || milestone.kind === "project" || milestone.kind === "lab" || milestone.kind === "reading"
        ? milestone.kind
        : "study",
      due: milestone.at,
      estimatedMinutes: Math.max(5, defaultEstimateMinutes),
      priority: milestone.kind === "exam" ? "high" : "medium",
    }));
}
