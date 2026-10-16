import type { TodoList } from "./simple-todo-model";

export type TodoTab = "tasks" | "completed" | "daily";

export interface TodoCourseSection {
  id: string;
  code: string;
  title: string;
}

interface LegacyTodoItem {
  id: string;
  text: string;
  done: boolean;
}

interface LegacyTodoState {
  academic?: Record<string, LegacyTodoItem[]>;
  personal?: LegacyTodoItem[];
}

interface LegacyTodoCandidate {
  item: LegacyTodoItem;
  list: TodoList;
}

const LEGACY_STORAGE_KEY = "lifeos.simple-todo.v1";
const TODO_TAB_STORAGE_KEY = "lifeos.simple-todo.active-tab.v1";
const CUSTOM_COURSES_STORAGE_KEY = "lifeos.simple-todo.custom-courses.v1";
const PERSONAL_LISTS_STORAGE_KEY = "lifeos.simple-todo.personal-lists.v1";
const PERSONAL_PROFILE_STORAGE_KEY = "lifeos.personal-profile.v1";

function normalizeTodoTab(value: string | null): TodoTab | null {
  if (value === "chores" || value === "roommates" || value === "academic" || value === "personal") {
    return "tasks";
  }
  return value === "tasks" || value === "completed" || value === "daily"
    ? value
    : null;
}

export function readTodoTab(storage: Storage): TodoTab | null {
  return normalizeTodoTab(storage.getItem(TODO_TAB_STORAGE_KEY));
}

export function writeTodoTab(storage: Storage, tab: TodoTab): void {
  storage.setItem(TODO_TAB_STORAGE_KEY, tab);
}

export function readCustomTodoCourses(storage: Storage): TodoCourseSection[] {
  const raw = storage.getItem(CUSTOM_COURSES_STORAGE_KEY);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];

    return parsed.flatMap((value) => {
      if (!value || typeof value !== "object") return [];
      const candidate = value as Partial<TodoCourseSection>;
      if (typeof candidate.id !== "string" || typeof candidate.code !== "string") return [];

      const code = candidate.code.trim();
      if (!code) return [];
      const title = typeof candidate.title === "string" && candidate.title.trim()
        ? candidate.title.trim()
        : code;

      return [{ id: candidate.id, code, title }];
    });
  } catch {
    return [];
  }
}

export function writeCustomTodoCourses(storage: Storage, courses: TodoCourseSection[]): void {
  storage.setItem(CUSTOM_COURSES_STORAGE_KEY, JSON.stringify(courses));
}

export function readPersonalTodoLists(storage: Storage): string[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(PERSONAL_LISTS_STORAGE_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.flatMap(value => {
      if (typeof value !== "string") return [];
      const name = value.trim();
      return name && name.length <= 120 ? [name] : [];
    }))];
  } catch { return []; }
}

export function writePersonalTodoLists(storage: Storage, names: string[]): void {
  storage.setItem(PERSONAL_LISTS_STORAGE_KEY, JSON.stringify(names));
}

export function createCustomTodoCourse(name: string, now = Date.now()): TodoCourseSection {
  const title = name.trim();
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "class";
  return {
    id: `custom-${slug}-${now.toString(36)}`,
    code: title,
    title,
  };
}

export function readLegacyTodoState(storage: Storage): LegacyTodoState | null {
  const profile = storage.getItem(PERSONAL_PROFILE_STORAGE_KEY);
  if (profile && profile !== "josh") return null;

  const raw = storage.getItem(LEGACY_STORAGE_KEY);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as LegacyTodoState
      : null;
  } catch {
    return null;
  }
}

export function legacyTodoCandidates(state: LegacyTodoState): LegacyTodoCandidate[] {
  const personal = Array.isArray(state.personal)
    ? state.personal.map(item => ({ item, list: "personal" as const }))
    : [];

  const academic = Object.entries(state.academic ?? {}).flatMap(([courseId, items]) =>
    (Array.isArray(items) ? items : []).map(item => ({
      item,
      list: `academic:${courseId}` as const,
    })));

  return [...personal, ...academic];
}
