import type { AcademicCourse, CourseWorkItem } from "./course-model";
import { JOSH_FALL_2026_COURSES } from "@/lib/personalization/josh-courses";

const ACADEMIC_WORKSPACE_KEY = "lifeos.academics.v1";
export const ACADEMIC_WORKSPACE_CHANGED_EVENT = "lifeos:academics-changed";

export interface AcademicWorkspace {
  version: 1;
  courses: AcademicCourse[];
  work: CourseWorkItem[];
}

export const DEFAULT_JOSH_ACADEMIC_WORKSPACE: AcademicWorkspace = {
  version: 1,
  courses: JOSH_FALL_2026_COURSES,
  work: [],
};

export function loadAcademicWorkspace(storage: Pick<Storage, "getItem">): AcademicWorkspace {
  try {
    const raw = storage.getItem(ACADEMIC_WORKSPACE_KEY);
    if (!raw) return DEFAULT_JOSH_ACADEMIC_WORKSPACE;
    const parsed = JSON.parse(raw) as Partial<AcademicWorkspace>;
    return {
      version: 1,
      courses: Array.isArray(parsed.courses) ? parsed.courses : DEFAULT_JOSH_ACADEMIC_WORKSPACE.courses,
      work: Array.isArray(parsed.work) ? parsed.work : [],
    };
  } catch {
    return DEFAULT_JOSH_ACADEMIC_WORKSPACE;
  }
}

export function saveAcademicWorkspace(
  storage: Pick<Storage, "setItem">,
  workspace: AcademicWorkspace,
): AcademicWorkspace {
  const normalized: AcademicWorkspace = {
    version: 1,
    courses: [...workspace.courses],
    work: [...workspace.work],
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
