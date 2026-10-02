import type { AcademicCourse, CourseWorkItem } from "./course-model";
import type { AcademicSection, GradeEntry, SyllabusMilestone } from "./academic-record";
import { JOSH_FALL_2026_COURSES } from "@/lib/personalization/josh-courses";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { coursesForProfile } from "@/lib/personalization/profile-courses";

const ACADEMIC_WORKSPACE_KEY = "lifeos.academics.v1";
export const ACADEMIC_WORKSPACE_CHANGED_EVENT = "lifeos:academics-changed";

export interface AcademicWorkspace {
  version: 1 | 2;
  courses: AcademicCourse[];
  sections?: AcademicSection[];
  work: CourseWorkItem[];
  syllabus?: SyllabusMilestone[];
  grades?: GradeEntry[];
}

export const DEFAULT_JOSH_ACADEMIC_WORKSPACE: AcademicWorkspace = {
  version: 2,
  courses: JOSH_FALL_2026_COURSES,
  sections: [],
  work: [],
  syllabus: [],
  grades: [],
};

export function loadAcademicWorkspace(storage: Pick<Storage, "getItem">): AcademicWorkspace {
  const defaults = { ...DEFAULT_JOSH_ACADEMIC_WORKSPACE, courses: coursesForProfile(resolvePersonalProfile(storage)?.id ?? null) };
  try {
    const raw = storage.getItem(ACADEMIC_WORKSPACE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AcademicWorkspace> & { version?: number };
    return {
      version: 2,
      courses: Array.isArray(parsed.courses) ? parsed.courses : defaults.courses,
      sections: Array.isArray(parsed.sections) ? parsed.sections : [],
      work: Array.isArray(parsed.work) ? parsed.work : [],
      syllabus: Array.isArray(parsed.syllabus) ? parsed.syllabus : [],
      grades: Array.isArray(parsed.grades) ? parsed.grades : [],
    };
  } catch {
    return defaults;
  }
}

export function saveAcademicWorkspace(
  storage: Pick<Storage, "setItem">,
  workspace: AcademicWorkspace,
): AcademicWorkspace {
  const normalized: AcademicWorkspace = {
    version: 2,
    courses: [...workspace.courses],
    sections: [...(workspace.sections ?? [])],
    work: [...workspace.work],
    syllabus: [...(workspace.syllabus ?? [])],
    grades: [...(workspace.grades ?? [])],
  };
  storage.setItem(ACADEMIC_WORKSPACE_KEY, JSON.stringify(normalized));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<AcademicWorkspace>(ACADEMIC_WORKSPACE_CHANGED_EVENT, { detail: normalized }));
  }
  return normalized;
}

export function upsertCourseWorkItem(workspace: AcademicWorkspace, item: CourseWorkItem): AcademicWorkspace {
  const work = workspace.work.filter((candidate) => candidate.id !== item.id);
  work.push(item);
  return { ...workspace, work };
}

export function removeCourseWorkItem(workspace: AcademicWorkspace, id: string): AcademicWorkspace {
  return { ...workspace, work: workspace.work.filter((item) => item.id !== id) };
}

export function upsertAcademicSection(workspace: AcademicWorkspace, section: AcademicSection): AcademicWorkspace {
  return {
    ...workspace,
    sections: [...(workspace.sections ?? []).filter((item) => item.id !== section.id), section],
  };
}

export function removeAcademicSection(workspace: AcademicWorkspace, id: string): AcademicWorkspace {
  return { ...workspace, sections: (workspace.sections ?? []).filter((item) => item.id !== id) };
}

export function upsertSyllabusMilestone(workspace: AcademicWorkspace, milestone: SyllabusMilestone): AcademicWorkspace {
  return {
    ...workspace,
    syllabus: [...(workspace.syllabus ?? []).filter((item) => item.id !== milestone.id), milestone],
  };
}

export function removeSyllabusMilestone(workspace: AcademicWorkspace, id: string): AcademicWorkspace {
  return { ...workspace, syllabus: (workspace.syllabus ?? []).filter((item) => item.id !== id) };
}

export function upsertGradeEntry(workspace: AcademicWorkspace, grade: GradeEntry): AcademicWorkspace {
  return {
    ...workspace,
    grades: [...(workspace.grades ?? []).filter((item) => item.id !== grade.id), grade],
  };
}

export function removeGradeEntry(workspace: AcademicWorkspace, id: string): AcademicWorkspace {
  return { ...workspace, grades: (workspace.grades ?? []).filter((item) => item.id !== id) };
}
